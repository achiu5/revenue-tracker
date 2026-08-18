import incidents from '../../data/processed/revenue_incidents.json';
import { ResolutionStatus } from '@/types/case';
import type { CanonicalIncident } from '@/types/canonical';
import type { RawHotCarRow, RawMissedParkingRow, RawWorkbook } from '@/types/raw';
import {
  DataSourceError,
  type RowLocator,
  type ValetDataSource,
} from './dataSource';

function resolutionStatus(row: CanonicalIncident): ResolutionStatus {
  if (row.charge_status === 'Charged') return ResolutionStatus.RESOLVED_CHARGED;
  // Resolved, but $0 recovered — closed without any revenue changing hands.
  if (row.charge_status === 'No Charge Due') return ResolutionStatus.RESOLVED_NO_CHARGE;
  if (row.operational_status === 'Gone') return ResolutionStatus.WRITTEN_OFF;
  if (row.charge_status === 'Not Charged') return ResolutionStatus.OPEN;
  if (row.operational_status === 'Unresolved') return ResolutionStatus.OPEN;
  if (row.operational_status === 'Found') return ResolutionStatus.INVESTIGATING;
  return ResolutionStatus.OPEN;
}

function chargeStatusText(row: CanonicalIncident): string {
  if (row.charge_status === 'Charged') return 'Yes';
  if (row.charge_status === 'Not Charged') return 'No';
  if (row.charge_status === 'No Charge Due') return 'No';
  return '';
}

function guestStatusText(row: CanonicalIncident): string {
  if (row.operational_status === 'Gone') return 'No';
  if (row.operational_status === 'Unresolved') return 'Yes';
  return '';
}

function resolutionDate(row: CanonicalIncident): string {
  if (
    row.charge_status === 'Charged' ||
    row.charge_status === 'No Charge Due' ||
    row.operational_status === 'Gone'
  ) {
    return row.date ?? '';
  }
  return '';
}

function toMissedParkingRow(row: CanonicalIncident): RawMissedParkingRow {
  return {
    'Incident ID': row.incident_id,
    Date: row.date,
    Name: row.name,
    Folio: row.folio,
    Rate: row.rate,
    Tax: row.tax,
    Charged: chargeStatusText(row),
    'Checked Out': row.operational_status === 'Gone' ? 'Yes' : '',
    'Resolution Status': resolutionStatus(row),
    'Resolution Date': resolutionDate(row),
    'Amount Recovered': row.recovered_amount,
  };
}

function toHotCarRow(row: CanonicalIncident): RawHotCarRow {
  return {
    'Incident ID': row.incident_id,
    Date: row.date,
    Ticket: row.ticket_number,
    'Ticket Name': row.name,
    'Reservation Name': row.fosse_reservation_name ?? row.name,
    Folio: row.folio,
    Rate: row.rate,
    Tax: row.tax,
    'Resolution Status': resolutionStatus(row),
    'In House': guestStatusText(row),
    Charged: chargeStatusText(row),
    'Resolution Date': resolutionDate(row),
    'Amount Recovered': row.recovered_amount,
  };
}

export class ProcessedDataSource implements ValetDataSource {
  readonly id = 'processed-csv';
  readonly label = 'Processed CSV data';
  readonly canWrite = false;

  async fetchWorkbook(): Promise<RawWorkbook> {
    const rows = incidents as CanonicalIncident[];
    return {
      missedParking: rows
        .filter((row) => row.incident_type === 'Missed Parking')
        .map(toMissedParkingRow),
      hotCars: rows.filter((row) => row.incident_type === 'Hot Ticket').map(toHotCarRow),
      fetchedAt: new Date(),
      sourceLabel: this.label,
    };
  }

  async resolveCase(_locator: RowLocator): Promise<void> {
    throw new DataSourceError(
      'Processed CSV data is read-only',
      'Run the ETL again after updating the raw CSV source files.',
      false,
    );
  }
}
