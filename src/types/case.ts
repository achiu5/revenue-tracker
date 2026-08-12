/**
 * The normalized valet case model.
 *
 * This is the single shape the entire UI reads. Raw workbook rows (Excel today,
 * Microsoft Graph later) are converted into `ValetCase` by `utils/normalize.ts`
 * and never reach a component in raw form.
 */

// ---------------------------------------------------------------------------
// Enums — stable internal vocabulary
// ---------------------------------------------------------------------------

/**
 * Which leakage pathway the case came from.
 *
 * MISSED_PARKING: the car was parked and the guest is known, but the parking
 * charge never landed on the folio.
 * HOT_TICKET: a valet ticket exists but has not been tied to a reservation or
 * folio yet ("hot car" in the original workbook).
 */
export const CaseType = {
  MISSED_PARKING: 'MISSED_PARKING',
  HOT_TICKET: 'HOT_TICKET',
} as const;
export type CaseType = (typeof CaseType)[keyof typeof CaseType];

/** Where the guest physically is. Drives whether a charge is still postable. */
export const GuestStatus = {
  IN_HOUSE: 'IN_HOUSE',
  CHECKED_OUT: 'CHECKED_OUT',
  UNKNOWN: 'UNKNOWN',
} as const;
export type GuestStatus = (typeof GuestStatus)[keyof typeof GuestStatus];

/** State of the money movement itself, independent of case workflow state. */
export const ChargeStatus = {
  NOT_CHARGED: 'NOT_CHARGED',
  CHARGED: 'CHARGED',
  /** Charge was posted then backed out — money is lost, not recovered. */
  REVERSED: 'REVERSED',
  UNKNOWN: 'UNKNOWN',
} as const;
export type ChargeStatus = (typeof ChargeStatus)[keyof typeof ChargeStatus];

/**
 * Workflow state of the case.
 *
 * Only OPEN and INVESTIGATING count toward current potential revenue loss.
 * Everything else is terminal. Note that three terminal states recover $0 —
 * they clear the case off the books without any money coming back, which is
 * exactly why recovery rate must not be computed as "closed / total".
 */
export const ResolutionStatus = {
  OPEN: 'OPEN',
  INVESTIGATING: 'INVESTIGATING',
  /** Terminal, money recovered. */
  RESOLVED_CHARGED: 'RESOLVED_CHARGED',
  /** Terminal, $0 — legitimately should not have been charged (comp, employee, re-park). */
  RESOLVED_NO_CHARGE: 'RESOLVED_NO_CHARGE',
  /** Terminal, $0 — the same physical car recorded twice. */
  DUPLICATE: 'DUPLICATE',
  /** Terminal, $0 — guest gone and uncollectible. This is realized loss. */
  WRITTEN_OFF: 'WRITTEN_OFF',
} as const;
export type ResolutionStatus =
  (typeof ResolutionStatus)[keyof typeof ResolutionStatus];

/** Resolution states that still hold revenue at risk. */
export const UNRESOLVED_STATUSES: readonly ResolutionStatus[] = [
  ResolutionStatus.OPEN,
  ResolutionStatus.INVESTIGATING,
];

/** Terminal states. Complement of UNRESOLVED_STATUSES. */
export const RESOLVED_STATUSES: readonly ResolutionStatus[] = [
  ResolutionStatus.RESOLVED_CHARGED,
  ResolutionStatus.RESOLVED_NO_CHARGE,
  ResolutionStatus.DUPLICATE,
  ResolutionStatus.WRITTEN_OFF,
];

/**
 * The next physical action a person must take. Derived, never stored — it is a
 * function of guest status, folio presence and charge status.
 */
export const WorkState = {
  /** No folio / no reservation match yet. Cannot even attempt a charge. */
  NEEDS_MATCH: 'NEEDS_MATCH',
  /** Matched to a folio, charge not posted, guest still reachable. */
  NEEDS_CHARGE: 'NEEDS_CHARGE',
  /** Guest has departed with the folio closed — needs a reverse-folio posting. */
  NEEDS_REVERSAL: 'NEEDS_REVERSAL',
  /** Terminal. */
  RESOLVED: 'RESOLVED',
} as const;
export type WorkState = (typeof WorkState)[keyof typeof WorkState];

/**
 * Data-quality problems detected during normalization.
 *
 * Suspicious records are always flagged and kept, never dropped — a silently
 * deleted record is indistinguishable from revenue that was never at risk.
 */
export const DataQualityFlag = {
  MISSING_FOLIO: 'MISSING_FOLIO',
  MISSING_RESERVATION: 'MISSING_RESERVATION',
  MISSING_GUEST_NAME: 'MISSING_GUEST_NAME',
  MISSING_DATE: 'MISSING_DATE',
  UNPARSEABLE_DATE: 'UNPARSEABLE_DATE',
  FUTURE_DATE: 'FUTURE_DATE',
  MISSING_RATE: 'MISSING_RATE',
  MISSING_TAX: 'MISSING_TAX',
  /** Tax is not within tolerance of the expected rate × tax percentage. */
  TAX_MISMATCH: 'TAX_MISMATCH',
  /** Another case shares this ticket number. */
  DUPLICATE_TICKET: 'DUPLICATE_TICKET',
  /** Another case shares folio + date + amount. */
  POSSIBLE_DUPLICATE_RECORD: 'POSSIBLE_DUPLICATE_RECORD',
  /** The source status text did not map to any known value. */
  AMBIGUOUS_STATUS: 'AMBIGUOUS_STATUS',
  /** Terminal state but no resolution date, so time-to-resolution is unknown. */
  RESOLVED_WITHOUT_DATE: 'RESOLVED_WITHOUT_DATE',
  /** Marked recovered but the amount is missing or zero. */
  RECOVERY_AMOUNT_MISSING: 'RECOVERY_AMOUNT_MISSING',
  /** Resolution date precedes the reported date. */
  RESOLUTION_BEFORE_REPORT: 'RESOLUTION_BEFORE_REPORT',
  /**
   * The row reads as open, but carries evidence it was actually closed — a
   * resolution date, or a charge already posted. Treated as open (so the
   * money stays visible) and flagged for a human to reconcile.
   */
  CONTRADICTORY_STATUS: 'CONTRADICTORY_STATUS',
} as const;
export type DataQualityFlag =
  (typeof DataQualityFlag)[keyof typeof DataQualityFlag];

/** Human-readable copy for each flag, shown in the case drawer and data-quality panel. */
export const DATA_QUALITY_LABELS: Record<DataQualityFlag, string> = {
  MISSING_FOLIO: 'No folio on record',
  MISSING_RESERVATION: 'No reservation match',
  MISSING_GUEST_NAME: 'No guest name',
  MISSING_DATE: 'Date is blank',
  UNPARSEABLE_DATE: 'Date could not be read',
  FUTURE_DATE: 'Date is in the future',
  MISSING_RATE: 'Rate is blank',
  MISSING_TAX: 'Tax is blank',
  TAX_MISMATCH: 'Tax does not match rate',
  DUPLICATE_TICKET: 'Ticket number appears more than once',
  POSSIBLE_DUPLICATE_RECORD: 'Possible duplicate record',
  AMBIGUOUS_STATUS: 'Status text not recognized',
  RESOLVED_WITHOUT_DATE: 'Resolved with no resolution date',
  RECOVERY_AMOUNT_MISSING: 'Recovered but no amount recorded',
  RESOLUTION_BEFORE_REPORT: 'Resolved before it was reported',
  CONTRADICTORY_STATUS: 'Marked open but appears already closed',
};

// ---------------------------------------------------------------------------
// Aging
// ---------------------------------------------------------------------------

export const AgingBucket = {
  D0_1: '0-1 days',
  D2_3: '2-3 days',
  D4_7: '4-7 days',
  D8_14: '8-14 days',
  D15_PLUS: '15+ days',
} as const;
export type AgingBucket = (typeof AgingBucket)[keyof typeof AgingBucket];

/** Ordered oldest-last. Charts and filters iterate this, never Object.values. */
export const AGING_BUCKET_ORDER: readonly AgingBucket[] = [
  AgingBucket.D0_1,
  AgingBucket.D2_3,
  AgingBucket.D4_7,
  AgingBucket.D8_14,
  AgingBucket.D15_PLUS,
];

// ---------------------------------------------------------------------------
// The case
// ---------------------------------------------------------------------------

/** Pointer back to the originating workbook row, for write-back and audit. */
export interface SourceRef {
  /** Worksheet or table name, e.g. "Missed Parking". */
  sheet: string;
  /** Zero-based row index within the table body (excludes the header row). */
  rowIndex: number;
}

/** A normalized case. All monetary fields are USD numbers, never strings. */
export interface ValetCase {
  caseId: string;
  caseType: CaseType;

  /** Null when the source date was blank or unreadable; see qualityFlags. */
  dateReported: Date | null;

  ticketNumber: string | null;
  /** Vehicle description from the valet ticket, e.g. "Black Toyota Camry". */
  ticketName: string | null;
  /** Name on the PMS reservation (Fosse). */
  reservationName: string | null;
  guestName: string | null;
  folio: string | null;

  rate: number;
  tax: number;

  guestStatus: GuestStatus;
  chargeStatus: ChargeStatus;
  resolutionStatus: ResolutionStatus;

  resolutionDate: Date | null;
  /** Dollars actually recovered. 0 for terminal-but-uncollected states. */
  amountRecovered: number;

  notes: string | null;

  createdAt: Date;
  updatedAt: Date;

  qualityFlags: DataQualityFlag[];
  source: SourceRef;
}

/**
 * A case plus its computed fields.
 *
 * Derived values live here rather than on `ValetCase` so there is exactly one
 * place they are calculated (`deriveCase`) and no component can invent its own
 * version of "days open".
 */
export interface DerivedCase extends ValetCase {
  /** rate + tax. The unit of revenue at risk. */
  amountAtRisk: number;
  /** True when the case still counts toward current potential revenue loss. */
  isUnresolved: boolean;
  /**
   * Whole days between report and resolution (or today, if still open).
   * Null when dateReported is unknown.
   */
  daysOpen: number | null;
  agingBucket: AgingBucket | null;
  workState: WorkState;
  /** 0-100. Higher means it should be worked first. See selectors/priority.ts. */
  priorityScore: number;
  /** Best available human label: guest name, else reservation name, else ticket name. */
  displayName: string;
  hasQualityIssue: boolean;
}
