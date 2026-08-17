/**
 * Raw workbook rows -> normalized `ValetCase[]`.
 *
 * Design rules:
 *  1. Nothing is ever dropped. Bad rows are kept and flagged.
 *  2. Status text is matched case- and whitespace-insensitively, then mapped to
 *     an enum. Unrecognized text produces AMBIGUOUS_STATUS, never a silent
 *     default that would understate revenue at risk.
 *  3. Derived values are computed in exactly one place (`deriveCase`).
 */

import {
  AGING_BUCKET_ORDER,
  AgingBucket,
  CaseType,
  ChargeStatus,
  DataQualityFlag,
  DerivedCase,
  GuestStatus,
  ResolutionStatus,
  UNRESOLVED_STATUSES,
  ValetCase,
  WorkState,
} from '@/types/case';
import type {
  RawHotCarRow,
  RawMissedParkingRow,
  RawWorkbook,
} from '@/types/raw';
import { daysBetween, parseSpreadsheetDate, startOfDay, today } from './date';
import { parseMoney, roundCents } from './money';

/** Sales tax on parking. Used only to validate the tax cell, never to overwrite it. */
export const EXPECTED_TAX_RATE = 0.0825;
const TAX_TOLERANCE = 0.02; // dollars

// ---------------------------------------------------------------------------
// Primitive coercion
// ---------------------------------------------------------------------------

/** Trim, collapse internal whitespace, and turn empties into null. */
export function normText(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).replace(/\s+/g, ' ').trim();
  if (!s) return null;
  // Spreadsheet placeholders that mean "nothing", not a real value.
  if (/^(n\/?a|none|null|-{1,3}|\?+|tbd|unknown)$/i.test(s)) return null;
  return s;
}

/** Title-cases a name so "JOHN SMITH", "john smith" and "John Smith" agree. */
export function normName(value: unknown): string | null {
  const s = normText(value);
  if (!s) return null;
  // Leave strings that already mix case alone — they are probably intentional
  // ("McDonald", "van der Berg"). Only rewrite all-upper or all-lower.
  if (s !== s.toUpperCase() && s !== s.toLowerCase()) return s;
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bMc([a-z])/g, (_, c: string) => `Mc${c.toUpperCase()}`);
}

/** Uppercases and strips spaces from identifiers like folios and tickets. */
export function normIdentifier(value: unknown): string | null {
  const s = normText(value);
  return s ? s.toUpperCase().replace(/\s+/g, '') : null;
}

/**
 * Yes/No columns. Returns null for anything unrecognized so the caller can
 * distinguish "explicitly No" from "nobody filled this in".
 */
export function parseYesNo(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  const s = normText(value);
  if (!s) return null;
  if (/^(y|yes|true|1|x|✓|done|complete[d]?|charged|posted)$/i.test(s)) return true;
  if (/^(n|no|false|0|not charged|pending|open)$/i.test(s)) return false;
  return null;
}

// ---------------------------------------------------------------------------
// Status mapping
// ---------------------------------------------------------------------------

/**
 * Map the free-text "Resolution Status" column onto the enum.
 *
 * The workbook currently contains: Open, Investigating, Resolved - Charged,
 * Resolved - No Charge, Duplicate. Matching is done on a squashed key so
 * "resolved-charged", "Resolved – Charged" (en dash) and "RESOLVED  CHARGED"
 * all land in the same bucket.
 */
export function parseResolutionStatus(
  value: unknown,
): { status: ResolutionStatus | null; ambiguous: boolean } {
  const s = normText(value);
  if (!s) return { status: null, ambiguous: false };

  const key = s.toLowerCase().replace(/[\s_–—-]+/g, ' ').trim();

  if (/^open$|^new$|^outstanding$/.test(key)) {
    return { status: ResolutionStatus.OPEN, ambiguous: false };
  }
  if (/^investigat/.test(key) || key === 'in progress' || key === 'researching') {
    return { status: ResolutionStatus.INVESTIGATING, ambiguous: false };
  }
  if (/^duplicate/.test(key) || key === 'dupe') {
    return { status: ResolutionStatus.DUPLICATE, ambiguous: false };
  }
  if (/written off|write off|uncollect|lost/.test(key)) {
    return { status: ResolutionStatus.WRITTEN_OFF, ambiguous: false };
  }
  if (/^resolved/.test(key) || /^closed/.test(key)) {
    if (/no charge|not charged|comp|waive/.test(key)) {
      return { status: ResolutionStatus.RESOLVED_NO_CHARGE, ambiguous: false };
    }
    // "Resolved", "Resolved - Charged", "Closed - Posted" all mean money in.
    return { status: ResolutionStatus.RESOLVED_CHARGED, ambiguous: false };
  }

  return { status: null, ambiguous: true };
}

export function parseGuestStatus(row: {
  inHouse?: unknown;
  checkedOut?: unknown;
}): GuestStatus {
  const inHouse = parseYesNo(row.inHouse);
  if (inHouse === true) return GuestStatus.IN_HOUSE;
  if (inHouse === false) return GuestStatus.CHECKED_OUT;

  const checkedOut = parseYesNo(row.checkedOut);
  if (checkedOut === true) return GuestStatus.CHECKED_OUT;
  if (checkedOut === false) return GuestStatus.IN_HOUSE;

  return GuestStatus.UNKNOWN;
}

export function parseChargeStatus(args: {
  charged?: unknown;
  reverseFolio?: unknown;
}): ChargeStatus {
  if (parseYesNo(args.reverseFolio) === true) return ChargeStatus.REVERSED;
  const charged = parseYesNo(args.charged);
  if (charged === true) return ChargeStatus.CHARGED;
  if (charged === false) return ChargeStatus.NOT_CHARGED;
  return ChargeStatus.UNKNOWN;
}

// ---------------------------------------------------------------------------
// Row -> case
// ---------------------------------------------------------------------------

interface RowContext {
  sheet: string;
  rowIndex: number;
  fetchedAt: Date;
}

function baseFinancials(
  rate: unknown,
  tax: unknown,
  flags: DataQualityFlag[],
): { rate: number; tax: number } {
  const parsedRate = parseMoney(rate);
  const parsedTax = parseMoney(tax);

  if (parsedRate == null) flags.push(DataQualityFlag.MISSING_RATE);
  if (parsedTax == null) flags.push(DataQualityFlag.MISSING_TAX);

  const r = parsedRate ?? 0;
  const t = parsedTax ?? 0;

  // Flag, but never correct — an unexpected tax may be a legitimate override.
  if (parsedRate != null && parsedTax != null && r > 0) {
    if (Math.abs(t - r * EXPECTED_TAX_RATE) > TAX_TOLERANCE) {
      flags.push(DataQualityFlag.TAX_MISMATCH);
    }
  }

  return { rate: roundCents(r), tax: roundCents(t) };
}

function applyDateFlags(
  raw: unknown,
  parsed: Date | null,
  flags: DataQualityFlag[],
): void {
  const hasText = normText(raw) != null;
  if (!parsed) {
    flags.push(hasText ? DataQualityFlag.UNPARSEABLE_DATE : DataQualityFlag.MISSING_DATE);
  } else if (parsed.getTime() > today().getTime()) {
    flags.push(DataQualityFlag.FUTURE_DATE);
  }
}

function applyResolutionFlags(
  status: ResolutionStatus,
  resolutionDate: Date | null,
  dateReported: Date | null,
  amountRecovered: number,
  flags: DataQualityFlag[],
  chargeStatus?: ChargeStatus,
): void {
  const resolved = !UNRESOLVED_STATUSES.includes(status);

  if (!resolved) {
    // An "open" row that already has a resolution date, or a charge posted
    // against it, is telling two different stories. We keep it open — that is
    // the conservative reading, since counting it as recovered would erase
    // real exposure — and flag it so someone reconciles the source row.
    if (resolutionDate || chargeStatus === ChargeStatus.CHARGED) {
      flags.push(DataQualityFlag.CONTRADICTORY_STATUS);
    }
    return;
  }

  if (!resolutionDate) {
    flags.push(DataQualityFlag.RESOLVED_WITHOUT_DATE);
  } else if (dateReported && resolutionDate.getTime() < dateReported.getTime()) {
    flags.push(DataQualityFlag.RESOLUTION_BEFORE_REPORT);
  }

  if (status === ResolutionStatus.RESOLVED_CHARGED && amountRecovered <= 0) {
    flags.push(DataQualityFlag.RECOVERY_AMOUNT_MISSING);
  }
}

/** Normalize one "Missed Parking" row. */
export function normalizeMissedParkingRow(
  row: RawMissedParkingRow,
  ctx: RowContext,
): ValetCase {
  const flags: DataQualityFlag[] = [];

  const dateReported = parseSpreadsheetDate(row.Date);
  applyDateFlags(row.Date, dateReported, flags);

  const { rate, tax } = baseFinancials(row.Rate, row.Tax, flags);

  const guestName = normName(row.Name);
  if (!guestName) flags.push(DataQualityFlag.MISSING_GUEST_NAME);

  const folio = normIdentifier(row.Folio);
  if (!folio) flags.push(DataQualityFlag.MISSING_FOLIO);

  const chargeStatus = parseChargeStatus({
    charged: row.Charged,
    reverseFolio: row['Reverse Folio'],
  });
  const guestStatus = parseGuestStatus({ checkedOut: row['Checked Out'] });

  // The current sheet has no resolution column, so a charged row IS the
  // resolution. When a Resolution Status column exists it takes precedence.
  const explicit = parseResolutionStatus(row['Resolution Status']);
  if (explicit.ambiguous) flags.push(DataQualityFlag.AMBIGUOUS_STATUS);

  let resolutionStatus: ResolutionStatus;
  if (explicit.status) {
    resolutionStatus = explicit.status;
  } else if (chargeStatus === ChargeStatus.CHARGED) {
    resolutionStatus = ResolutionStatus.RESOLVED_CHARGED;
  } else if (chargeStatus === ChargeStatus.REVERSED) {
    // Posted then backed out: closed, but the money is gone.
    resolutionStatus = ResolutionStatus.WRITTEN_OFF;
  } else {
    resolutionStatus = ResolutionStatus.OPEN;
  }

  const resolutionDate = parseSpreadsheetDate(row['Resolution Date']);
  const recoveredRaw = parseMoney(row['Amount Recovered']);
  const amountRecovered =
    resolutionStatus === ResolutionStatus.RESOLVED_CHARGED
      ? roundCents(recoveredRaw ?? rate + tax)
      : 0;

  applyResolutionFlags(
    resolutionStatus,
    resolutionDate,
    dateReported,
    amountRecovered,
    flags,
    chargeStatus,
  );

  return {
    caseId: normText(row['Incident ID']) ?? `MP-${String(ctx.rowIndex + 1).padStart(4, '0')}`,
    caseType: CaseType.MISSED_PARKING,
    dateReported,
    ticketNumber: null,
    ticketName: null,
    reservationName: null,
    guestName,
    folio,
    rate,
    tax,
    guestStatus,
    chargeStatus,
    resolutionStatus,
    resolutionDate,
    amountRecovered,
    notes: normText(row.Notes),
    createdAt: dateReported ?? ctx.fetchedAt,
    updatedAt: resolutionDate ?? dateReported ?? ctx.fetchedAt,
    qualityFlags: flags,
    source: { sheet: ctx.sheet, rowIndex: ctx.rowIndex },
  };
}

/** Normalize one "Hot Cars" row. */
export function normalizeHotCarRow(row: RawHotCarRow, ctx: RowContext): ValetCase {
  const flags: DataQualityFlag[] = [];

  const dateReported = parseSpreadsheetDate(row.Date);
  applyDateFlags(row.Date, dateReported, flags);

  const { rate, tax } = baseFinancials(row.Rate, row.Tax, flags);

  const ticketNumber = normIdentifier(row.Ticket);
  const ticketName = normText(row['Ticket Name']);
  const reservationName = normName(row['Reservation Name']);
  if (!reservationName) flags.push(DataQualityFlag.MISSING_RESERVATION);

  const folio = normIdentifier(row.Folio);
  if (!folio) flags.push(DataQualityFlag.MISSING_FOLIO);

  const { status, ambiguous } = parseResolutionStatus(row['Resolution Status']);
  if (ambiguous) flags.push(DataQualityFlag.AMBIGUOUS_STATUS);
  const resolutionStatus = status ?? ResolutionStatus.OPEN;

  const chargeStatus =
    resolutionStatus === ResolutionStatus.RESOLVED_CHARGED
      ? ChargeStatus.CHARGED
      : parseChargeStatus({ charged: row.Charged });

  const guestStatus = parseGuestStatus({ inHouse: row['In House'] });

  const resolutionDate = parseSpreadsheetDate(row['Resolution Date']);
  const recoveredRaw = parseMoney(row['Amount Recovered']);
  const amountRecovered =
    resolutionStatus === ResolutionStatus.RESOLVED_CHARGED
      ? roundCents(recoveredRaw ?? rate + tax)
      : 0;

  applyResolutionFlags(
    resolutionStatus,
    resolutionDate,
    dateReported,
    amountRecovered,
    flags,
    chargeStatus,
  );

  return {
    caseId: normText(row['Incident ID']) ?? `HT-${String(ctx.rowIndex + 1).padStart(4, '0')}`,
    caseType: CaseType.HOT_TICKET,
    dateReported,
    ticketNumber,
    ticketName,
    reservationName,
    guestName: reservationName,
    folio,
    rate,
    tax,
    guestStatus,
    chargeStatus,
    resolutionStatus,
    resolutionDate,
    amountRecovered,
    notes: normText(row.Notes),
    createdAt: dateReported ?? ctx.fetchedAt,
    updatedAt: resolutionDate ?? dateReported ?? ctx.fetchedAt,
    qualityFlags: flags,
    source: { sheet: ctx.sheet, rowIndex: ctx.rowIndex },
  };
}

// ---------------------------------------------------------------------------
// Cross-row duplicate detection
// ---------------------------------------------------------------------------

/**
 * Flag duplicates across the whole set. Runs after per-row normalization
 * because a duplicate is a property of the collection, not of a row.
 *
 * Two independent checks:
 *  - same ticket number appearing more than once
 *  - same folio + date + amount, which catches a row pasted twice
 *
 * Mutates in place; every member of a duplicate group is flagged, since we
 * cannot know which one is the original.
 */
export function flagDuplicates(cases: ValetCase[]): void {
  const byTicket = new Map<string, ValetCase[]>();
  const bySignature = new Map<string, ValetCase[]>();

  for (const c of cases) {
    if (c.ticketNumber) {
      const list = byTicket.get(c.ticketNumber) ?? [];
      list.push(c);
      byTicket.set(c.ticketNumber, list);
    }
    if (c.folio && c.dateReported) {
      const sig = `${c.caseType}|${c.folio}|${c.dateReported.getTime()}|${roundCents(
        c.rate + c.tax,
      )}`;
      const list = bySignature.get(sig) ?? [];
      list.push(c);
      bySignature.set(sig, list);
    }
  }

  for (const group of byTicket.values()) {
    if (group.length > 1) {
      for (const c of group) {
        if (!c.qualityFlags.includes(DataQualityFlag.DUPLICATE_TICKET)) {
          c.qualityFlags.push(DataQualityFlag.DUPLICATE_TICKET);
        }
      }
    }
  }

  for (const group of bySignature.values()) {
    if (group.length > 1) {
      for (const c of group) {
        if (!c.qualityFlags.includes(DataQualityFlag.POSSIBLE_DUPLICATE_RECORD)) {
          c.qualityFlags.push(DataQualityFlag.POSSIBLE_DUPLICATE_RECORD);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Derivation
// ---------------------------------------------------------------------------

export function agingBucketFor(days: number): AgingBucket {
  if (days <= 1) return AgingBucket.D0_1;
  if (days <= 3) return AgingBucket.D2_3;
  if (days <= 7) return AgingBucket.D4_7;
  if (days <= 14) return AgingBucket.D8_14;
  return AgingBucket.D15_PLUS;
}

/** Index of a bucket in the canonical order — used for sorting and ramp steps. */
export function agingBucketIndex(bucket: AgingBucket): number {
  return AGING_BUCKET_ORDER.indexOf(bucket);
}

function deriveWorkState(c: ValetCase): WorkState {
  if (!UNRESOLVED_STATUSES.includes(c.resolutionStatus)) return WorkState.RESOLVED;
  // No folio means nobody can post anything yet — matching comes first.
  if (!c.folio) return WorkState.NEEDS_MATCH;
  if (c.caseType === CaseType.HOT_TICKET && !c.reservationName) {
    return WorkState.NEEDS_MATCH;
  }
  if (c.guestStatus === GuestStatus.CHECKED_OUT) return WorkState.NEEDS_REVERSAL;
  return WorkState.NEEDS_CHARGE;
}

/**
 * Priority score, 0-100. Weighted so that the thing a manager should work next
 * floats to the top of the queue.
 *
 * Age dominates (a 20-day-old case is nearly uncollectible), then whether the
 * guest has already left, then whether it is even matchable, then dollars.
 * Amounts barely vary in this dataset, so dollars are the last tiebreaker.
 */
export function computePriorityScore(
  c: ValetCase,
  daysOpen: number | null,
  workState: WorkState,
  amountAtRisk: number,
): number {
  if (!UNRESOLVED_STATUSES.includes(c.resolutionStatus)) return 0;

  // Age: saturates at 21 days, worth up to 45 points.
  const age = Math.min(daysOpen ?? 0, 21) / 21;
  let score = age * 45;

  // A departed guest can no longer be charged normally: +25.
  if (c.guestStatus === GuestStatus.CHECKED_OUT) score += 25;
  else if (c.guestStatus === GuestStatus.UNKNOWN) score += 8;

  // Unmatched cases decay fastest — the ticket trail goes cold: +20.
  if (workState === WorkState.NEEDS_MATCH) score += 20;
  else if (workState === WorkState.NEEDS_REVERSAL) score += 10;

  // Dollars, normalized against a $200 ceiling: up to 10 points.
  score += Math.min(amountAtRisk / 200, 1) * 10;

  // Unknown date means we cannot age it at all — treat as needing triage.
  if (!c.dateReported) score += 5;

  return Math.round(Math.min(score, 100));
}

/**
 * Attach all computed fields.
 *
 * `asOf` is injected rather than read from the clock so that KPIs are
 * reproducible in tests and so historical "as of" views are possible later.
 */
export function deriveCase(c: ValetCase, asOf: Date = today()): DerivedCase {
  const amountAtRisk = roundCents(c.rate + c.tax);
  const isUnresolved = UNRESOLVED_STATUSES.includes(c.resolutionStatus);

  let daysOpen: number | null = null;
  if (c.dateReported) {
    const end = isUnresolved ? asOf : c.resolutionDate ?? asOf;
    daysOpen = Math.max(0, daysBetween(c.dateReported, end));
  }

  const workState = deriveWorkState(c);

  const displayName =
    c.guestName ?? c.reservationName ?? c.ticketName ?? 'Unidentified';

  return {
    ...c,
    amountAtRisk,
    isUnresolved,
    daysOpen,
    agingBucket: isUnresolved && daysOpen != null ? agingBucketFor(daysOpen) : null,
    workState,
    priorityScore: computePriorityScore(c, daysOpen, workState, amountAtRisk),
    displayName,
    hasQualityIssue: c.qualityFlags.length > 0,
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Convert a raw workbook into derived cases.
 *
 * This is the only function the data layer exposes upward. Swapping the mock
 * source for Microsoft Graph changes what produces `RawWorkbook`; everything
 * from here on is identical.
 */
export function normalizeWorkbook(
  workbook: RawWorkbook,
  asOf: Date = today(),
): DerivedCase[] {
  const fetchedAt = startOfDay(workbook.fetchedAt);

  const cases: ValetCase[] = [
    ...workbook.missedParking.map((row, i) =>
      normalizeMissedParkingRow(row, {
        sheet: 'Missed Parking',
        rowIndex: i,
        fetchedAt,
      }),
    ),
    ...workbook.hotCars.map((row, i) =>
      normalizeHotCarRow(row, { sheet: 'Hot Cars', rowIndex: i, fetchedAt }),
    ),
  ];

  // A Completed sheet, when present, carries rows of either type. The Case Type
  // column decides which normalizer to use; absent it, a ticket number implies
  // a hot ticket.
  if (workbook.completed?.length) {
    workbook.completed.forEach((row, i) => {
      const declared = normText(row['Case Type'])?.toLowerCase() ?? '';
      const isHot = declared.includes('hot') || (!declared && row.Ticket != null);
      const ctx = { sheet: 'Completed', rowIndex: i, fetchedAt };
      cases.push(
        isHot ? normalizeHotCarRow(row, ctx) : normalizeMissedParkingRow(row, ctx),
      );
    });
  }

  flagDuplicates(cases);

  return cases.map((c) => deriveCase(c, asOf));
}
