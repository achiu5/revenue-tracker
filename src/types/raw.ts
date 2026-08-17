/**
 * Raw workbook shapes — what a data source returns before normalization.
 *
 * Every field is `unknown` because this is untrusted spreadsheet content: a
 * "Rate" cell may arrive as 59, "59", "$59.00", "" or null depending on who
 * typed it and whether it came through Graph's formatted or unformatted API.
 * Narrowing happens exactly once, in utils/normalize.ts.
 */

export type RawCell = unknown;

/** A row from the "Missed Parking" table, keyed by its Excel header text. */
export interface RawMissedParkingRow {
  'Incident ID'?: RawCell;
  Date?: RawCell;
  Name?: RawCell;
  Folio?: RawCell;
  Rate?: RawCell;
  Tax?: RawCell;
  /** Yes/No in the current workbook. */
  Charged?: RawCell;
  /** Present in some versions of the tracker; absent in others. */
  'Checked Out'?: RawCell;
  'Reverse Folio'?: RawCell;
  Notes?: RawCell;
  /** Only present once the workbook gains a resolution workflow. */
  'Resolution Status'?: RawCell;
  'Resolution Date'?: RawCell;
  'Amount Recovered'?: RawCell;
}

/** A row from the "Hot Cars" table, keyed by its Excel header text. */
export interface RawHotCarRow {
  'Incident ID'?: RawCell;
  Date?: RawCell;
  Ticket?: RawCell;
  'Ticket Name'?: RawCell;
  'Reservation Name'?: RawCell;
  Folio?: RawCell;
  Rate?: RawCell;
  Tax?: RawCell;
  'Resolution Status'?: RawCell;
  'In House'?: RawCell;
  Charged?: RawCell;
  Notes?: RawCell;
  'Resolution Date'?: RawCell;
  'Amount Recovered'?: RawCell;
}

/**
 * The full payload a data source hands back.
 *
 * `completed` is optional: the current workbook has no Completed sheet, and
 * resolved Hot Cars are marked in place. When a Completed tab does exist its
 * rows are merged in, deduplicated by ticket number + date.
 */
export interface RawWorkbook {
  missedParking: RawMissedParkingRow[];
  hotCars: RawHotCarRow[];
  completed?: Array<RawMissedParkingRow & RawHotCarRow & { 'Case Type'?: RawCell }>;
  /** When the source was last read, for the "as of" stamp in the header. */
  fetchedAt: Date;
  /** Human label for where this came from, e.g. "Mock data" or the file name. */
  sourceLabel: string;
}
