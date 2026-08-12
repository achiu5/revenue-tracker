/**
 * The data-source contract.
 *
 * Everything above this line (normalization, selectors, hooks, UI) is written
 * against `ValetDataSource` and knows nothing about where rows come from.
 * Swapping the mock implementation for the Microsoft Graph one is a one-line
 * change in `getDataSource()` below.
 */

import type { RawWorkbook } from '@/types/raw';
import type { ResolutionStatus } from '@/types/case';

/** The fields a resolution action writes back to the source of record. */
export interface ResolutionPatch {
  resolutionStatus: ResolutionStatus;
  resolutionDate: Date;
  amountRecovered: number;
  notes?: string;
}

/** Identifies the physical row to update. Carried on every case as `source`. */
export interface RowLocator {
  sheet: string;
  rowIndex: number;
}

export interface ValetDataSource {
  /** Stable id, used in the header's "connected to" indicator. */
  readonly id: string;
  readonly label: string;

  /** Whether this source supports writes. The mock does; a read-only Graph scope would not. */
  readonly canWrite: boolean;

  /** Read the full workbook. Called on mount and on manual refresh. */
  fetchWorkbook(): Promise<RawWorkbook>;

  /** Mark a case resolved in the source of record. */
  resolveCase(locator: RowLocator, patch: ResolutionPatch): Promise<void>;
}

/**
 * Thrown for expected, user-presentable failures (auth expired, file moved,
 * network down) so the error UI can show a real message rather than a stack.
 */
export class DataSourceError extends Error {
  constructor(
    message: string,
    readonly detail?: string,
    readonly retryable = true,
  ) {
    super(message);
    this.name = 'DataSourceError';
  }
}
