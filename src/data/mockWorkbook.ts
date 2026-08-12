/**
 * Development fixture: a raw workbook shaped exactly like the real tracker.
 *
 * This deliberately produces MESSY data — blank folios, mixed-case Yes/No,
 * duplicate tickets, a malformed date, an all-caps name — so the normalization
 * layer and the data-quality UI are exercised in development rather than
 * discovered in production.
 *
 * Generation is seeded, so the dashboard shows the same numbers on every reload
 * and screenshots stay comparable.
 */

import type {
  RawHotCarRow,
  RawMissedParkingRow,
  RawWorkbook,
} from '@/types/raw';
import { addDays, toISODate, today } from '@/utils/date';

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) — deterministic across reloads and machines.
// ---------------------------------------------------------------------------

function makeRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = makeRandom(20260812);

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)];
}

function chance(p: number): boolean {
  return rand() < p;
}

function randInt(min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

const FIRST_NAMES = [
  'Marcus', 'Elena', 'David', 'Priya', 'James', 'Aisha', 'Robert', 'Sofia',
  'Michael', 'Yuki', 'Thomas', 'Camila', 'Daniel', 'Ingrid', 'Andre', 'Mei',
  'Christopher', 'Fatima', 'Nathan', 'Beatriz', 'Samuel', 'Nadia', 'Victor',
  'Rachel', 'Oliver', 'Amara', 'Henry', 'Leila', 'Gabriel', 'Simone',
];

const LAST_NAMES = [
  'Whitfield', 'Okonkwo', 'Marchetti', 'Nakamura', 'Castellanos', 'Bergstrom',
  'Adeyemi', 'Vasquez', 'Thornton', 'Reinhardt', 'Delacroix', 'Sandoval',
  'Kowalski', 'Ferreira', 'Lindqvist', 'Abbasi', 'Montgomery', 'Chaudhry',
  'Rossellini', 'Beaumont', 'Halvorsen', 'Espinoza', 'Fairbanks', 'Novotny',
];

const VEHICLES = [
  'Black Toyota Camry', 'Blue BMW X3', 'Black Mercedes GLC',
  'Silver Hyundai Tucson', 'White Tesla Model Y', 'Gray Audi Q5',
  'Red Jeep Wrangler', 'White Honda CR-V', 'Black Cadillac Escalade',
  'Silver Lexus RX', 'Blue Subaru Outback', 'Black Range Rover Sport',
  'White Ford Explorer', 'Gray Volvo XC90', 'Green Land Rover Defender',
];

const OPEN_NOTES = [
  'Ticket found in podium drawer, no reservation attached.',
  'Guest disputed charge at checkout, sent to AR for review.',
  'Overnight shift did not post; flagged at morning audit.',
  'Name on ticket does not match any in-house reservation.',
  'Third-party booking, folio routed to OTA master account.',
  'Vehicle retrieved by third party, ticket left unmatched.',
  'Group block — charge may belong to the master folio.',
  null, null, null, null,
];

const RESOLVED_NOTES = [
  'Matched to reservation via arrival date and vehicle description.',
  'Posted to folio, guest notified at checkout.',
  'Charged to card on file after guest confirmation.',
  'Reverse folio created and charge posted.',
  'Confirmed comped by front office manager.',
  'Duplicate of an earlier ticket for the same stay.',
  'Employee vehicle, no charge applicable.',
  null, null,
];

/**
 * How the rate varies in practice: the standard overnight rate, event pricing,
 * and a discounted rate. A comped park is never a case — there is no revenue to
 * lose — so $0 is deliberately absent.
 */
const RATE_TIERS = [59, 59, 59, 59, 59, 59, 65, 65, 45];
const TAX_RATE = 0.0825;

function fullName(): string {
  return `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
}

/**
 * Deliberately vary capitalization and formatting the way ten different people
 * typing into the same sheet would. The normalizer must absorb all of it.
 */
function messyYes(): string {
  return pick(['Yes', 'yes', 'YES', 'Y', 'y']);
}
function messyNo(): string {
  return pick(['No', 'no', 'NO', 'N', 'n', '']);
}
function messyName(name: string): string {
  const r = rand();
  if (r < 0.08) return name.toUpperCase();
  if (r < 0.14) return name.toLowerCase();
  if (r < 0.18) return `  ${name} `;
  return name;
}

/** Dates arrive as ISO strings, US strings, or raw Excel serials. */
function messyDate(d: Date): string | number {
  const r = rand();
  if (r < 0.55) return toISODate(d);
  if (r < 0.85) return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
  // Excel serial, the format the current file actually stores.
  const epoch = Date.UTC(1899, 11, 30);
  const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc - epoch) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Volume shaping
// ---------------------------------------------------------------------------

const HISTORY_DAYS = 120;

/**
 * Cases per day. Weekends run heavier (leisure arrivals, more valet volume) and
 * there is a deliberate spike ~5 weeks back so the trend charts have a story:
 * a staffing gap that produced a backlog, then recovered.
 */
function volumeForDay(daysAgo: number): number {
  const date = addDays(today(), -daysAgo);
  const dow = date.getDay();
  const weekendBoost = dow === 5 || dow === 6 ? 1.7 : dow === 0 ? 1.3 : 1;
  const spike = daysAgo >= 30 && daysAgo <= 44 ? 1.9 : 1;
  const base = 1.6 * weekendBoost * spike;
  return Math.max(0, Math.round(base + (rand() - 0.5) * 1.8));
}

/**
 * Probability a case reported `daysAgo` has been resolved by now.
 *
 * Recent cases are mostly still open (nobody has worked them yet); older ones
 * are largely closed. This is what makes the aging chart and the net-balance
 * line behave like a real backlog rather than a flat distribution.
 */
function resolvedProbability(daysAgo: number): number {
  if (daysAgo <= 1) return 0.05;
  if (daysAgo <= 3) return 0.3;
  if (daysAgo <= 7) return 0.62;
  if (daysAgo <= 14) return 0.82;
  if (daysAgo <= 30) return 0.9;
  return 0.96;
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

let folioCounter = 740_100;
let ticketCounter = 31_000;

function nextFolio(): string {
  folioCounter += randInt(3, 29);
  return `F-${folioCounter}`;
}

function nextTicket(): string {
  ticketCounter += randInt(7, 41);
  return `VT-0${ticketCounter}`;
}

interface ResolutionPlan {
  status: string;
  resolutionDate: string | number | undefined;
  amountRecovered: number | undefined;
}

function planResolution(reportedDaysAgo: number, gross: number): ResolutionPlan | null {
  if (!chance(resolvedProbability(reportedDaysAgo))) return null;

  // Most closures collect the money; the rest are legitimately uncollectible.
  const roll = rand();
  const status =
    roll < 0.68
      ? 'Resolved - Charged'
      : roll < 0.82
        ? 'Resolved - No Charge'
        : roll < 0.92
          ? 'Duplicate'
          : 'Written Off';

  // Time to resolution: usually a few days, occasionally a long tail.
  const lag = chance(0.12) ? randInt(8, 24) : randInt(1, 6);
  const resolvedDaysAgo = Math.max(0, reportedDaysAgo - lag);

  return {
    status,
    resolutionDate: messyDate(addDays(today(), -resolvedDaysAgo)),
    amountRecovered: status === 'Resolved - Charged' ? gross : undefined,
  };
}

function buildMissedParking(): RawMissedParkingRow[] {
  const rows: RawMissedParkingRow[] = [];

  for (let daysAgo = HISTORY_DAYS; daysAgo >= 0; daysAgo--) {
    const count = Math.round(volumeForDay(daysAgo) * 0.55);
    for (let i = 0; i < count; i++) {
      const rate = pick(RATE_TIERS);
      const tax = Math.round(rate * TAX_RATE * 100) / 100;
      const gross = Math.round((rate + tax) * 100) / 100;
      const plan = planResolution(daysAgo, gross);
      const charged = plan?.status === 'Resolved - Charged';

      // ~6% of rows are missing a folio entirely — the highest-risk records.
      const folio = chance(0.06) ? '' : nextFolio();
      // A departed guest can only be recovered via reverse folio.
      const checkedOut = daysAgo > 2 || chance(0.35);

      rows.push({
        Date: messyDate(addDays(today(), -daysAgo)),
        Name: messyName(fullName()),
        Folio: folio,
        Rate: chance(0.03) ? `$${rate.toFixed(2)}` : rate,
        Tax: tax,
        Charged: charged ? messyYes() : messyNo(),
        'Checked Out': checkedOut ? messyYes() : messyNo(),
        'Reverse Folio': plan?.status === 'Written Off' ? messyYes() : '',
        'Resolution Status': plan?.status ?? '',
        'Resolution Date': plan?.resolutionDate ?? '',
        'Amount Recovered': plan?.amountRecovered ?? '',
        Notes: plan ? pick(RESOLVED_NOTES) : pick(OPEN_NOTES),
      });
    }
  }

  // Seeded data-quality defects, so the flagging UI has real material.
  if (rows.length > 40) {
    rows[7].Date = 'last tuesday'; // unparseable
    rows[12].Rate = ''; // missing rate
    rows[19].Tax = 12.5; // tax does not match rate
    rows[26] = { ...rows[25] }; // exact duplicate record
    rows[33].Name = '';
    rows[40]['Resolution Status'] = 'pending mgr review'; // unrecognized status
  }

  return rows;
}

function buildHotCars(): RawHotCarRow[] {
  const rows: RawHotCarRow[] = [];

  for (let daysAgo = HISTORY_DAYS; daysAgo >= 0; daysAgo--) {
    const count = Math.round(volumeForDay(daysAgo) * 0.45);
    for (let i = 0; i < count; i++) {
      const rate = pick(RATE_TIERS);
      const tax = Math.round(rate * TAX_RATE * 100) / 100;
      const gross = Math.round((rate + tax) * 100) / 100;
      const plan = planResolution(daysAgo, gross);

      // Hot tickets are unmatched by definition, so blanks are much more common
      // here than on Missed Parking — that asymmetry is the point of the page.
      const matched = plan != null || chance(0.55);
      const reservation = matched ? messyName(fullName()) : '';
      const folio = matched && chance(0.85) ? nextFolio() : '';

      rows.push({
        Date: messyDate(addDays(today(), -daysAgo)),
        Ticket: nextTicket(),
        'Ticket Name': pick(VEHICLES),
        'Reservation Name': reservation,
        Folio: folio,
        Rate: rate,
        Tax: tax,
        'Resolution Status': plan?.status ?? pick(['Open', 'Open', 'Investigating']),
        'In House': daysAgo <= 2 && chance(0.5) ? messyYes() : messyNo(),
        Charged: plan?.status === 'Resolved - Charged' ? messyYes() : messyNo(),
        'Resolution Date': plan?.resolutionDate ?? '',
        'Amount Recovered': plan?.amountRecovered ?? '',
        Notes: plan ? pick(RESOLVED_NOTES) : pick(OPEN_NOTES),
      });
    }
  }

  // A repeated ticket number — the same car written up on two shifts.
  if (rows.length > 30) {
    rows[15].Ticket = rows[9].Ticket;
    rows[22]['Reservation Name'] = '';
    rows[29]['Resolution Status'] = '';
  }

  return rows;
}

/** Build the fixture once per module load, so the numbers are stable. */
export function buildMockWorkbook(): RawWorkbook {
  return {
    missedParking: buildMissedParking(),
    hotCars: buildHotCars(),
    fetchedAt: new Date(),
    sourceLabel: 'Mock data (development)',
  };
}
