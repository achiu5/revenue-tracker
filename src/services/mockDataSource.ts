/**
 * In-memory data source used for development.
 *
 * It simulates the things a real network source does — latency, occasional
 * failure, mutation that persists across refetches — so the loading, error and
 * optimistic-update paths in the UI are actually exercised.
 */

import type { RawWorkbook } from '@/types/raw';
import { buildMockWorkbook } from '@/data/mockWorkbook';
import { toISODate } from '@/utils/date';
import { ResolutionStatus } from '@/types/case';
import {
  DataSourceError,
  type ResolutionPatch,
  type RowLocator,
  type ValetDataSource,
} from './dataSource';

/** Set to a value above 0 to exercise the error state during development. */
const FAILURE_RATE = 0;
const LATENCY_MS = 420;

/** Map the enum back to the text the workbook stores, for write-back parity. */
const STATUS_TEXT: Record<ResolutionStatus, string> = {
  OPEN: 'Open',
  INVESTIGATING: 'Investigating',
  RESOLVED_CHARGED: 'Resolved - Charged',
  RESOLVED_NO_CHARGE: 'Resolved - No Charge',
  DUPLICATE: 'Duplicate',
  WRITTEN_OFF: 'Written Off',
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockDataSource implements ValetDataSource {
  readonly id = 'mock';
  readonly label = 'Mock data (development)';
  readonly canWrite = true;

  /** Built once and then mutated, so resolutions survive a refetch. */
  private workbook: RawWorkbook = buildMockWorkbook();

  async fetchWorkbook(): Promise<RawWorkbook> {
    await delay(LATENCY_MS);

    if (Math.random() < FAILURE_RATE) {
      throw new DataSourceError(
        'Could not load the valet tracker',
        'The mock data source returned a simulated network error.',
      );
    }

    return { ...this.workbook, fetchedAt: new Date() };
  }

  async resolveCase(locator: RowLocator, patch: ResolutionPatch): Promise<void> {
    await delay(260);

    const table =
      locator.sheet === 'Missed Parking'
        ? this.workbook.missedParking
        : locator.sheet === 'Hot Cars'
          ? this.workbook.hotCars
          : this.workbook.completed;

    const row = table?.[locator.rowIndex];
    if (!row) {
      throw new DataSourceError(
        'That case is no longer in the tracker',
        `Row ${locator.rowIndex} of "${locator.sheet}" was not found. Refresh and try again.`,
        false,
      );
    }

    // Write the same text a person would type, so the source stays readable
    // if someone opens the workbook directly.
    row['Resolution Status'] = STATUS_TEXT[patch.resolutionStatus];
    row['Resolution Date'] = toISODate(patch.resolutionDate);
    row['Amount Recovered'] = patch.amountRecovered || '';
    if (patch.resolutionStatus === ResolutionStatus.RESOLVED_CHARGED) {
      row.Charged = 'Yes';
    }
    if (patch.notes) row.Notes = patch.notes;
  }
}
