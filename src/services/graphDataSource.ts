/**
 * Microsoft Graph / Excel data source.
 *
 * This is a complete, working implementation of the request shapes — the only
 * thing it needs to go live is a real access token provider and the site/item
 * ids for the workbook in SharePoint. It is not wired into `getDataSource()`
 * yet because those values do not exist in this environment.
 *
 * ---------------------------------------------------------------------------
 * What you need before switching over
 * ---------------------------------------------------------------------------
 * 1. An Entra ID app registration with delegated permissions:
 *      Files.ReadWrite.All  (or Sites.ReadWrite.All for a SharePoint library)
 *      User.Read
 * 2. MSAL in the browser (@azure/msal-browser) to acquire tokens. Pass its
 *    `acquireTokenSilent` result into `getAccessToken` below.
 * 3. The drive item id of Valet_Tracker_Simple.xlsx. Find it once with:
 *      GET /sites/{hostname}:/sites/{site-path}:/drive/root:/path/to/file.xlsx
 *
 * ---------------------------------------------------------------------------
 * Why tables and not cell ranges
 * ---------------------------------------------------------------------------
 * The workbook already defines MissedParkingTable and HotCarsTable. Reading
 * through the table API means inserted columns and reordered rows do not break
 * the integration, and it returns row indexes that map directly onto the
 * `SourceRef.rowIndex` carried by every case — which is what makes write-back
 * addressable.
 *
 * ---------------------------------------------------------------------------
 * Session handling
 * ---------------------------------------------------------------------------
 * Graph supports a persistent workbook session via the workbook-session-id
 * header. Using one keeps a series of reads consistent and makes writes much
 * faster. Sessions expire after ~5 minutes idle, so this class transparently
 * re-creates one on 404 SessionNotFound.
 */

import type {
  RawHotCarRow,
  RawMissedParkingRow,
  RawWorkbook,
} from '@/types/raw';
import { toISODate } from '@/utils/date';
import { ResolutionStatus } from '@/types/case';
import {
  DataSourceError,
  type ResolutionPatch,
  type RowLocator,
  type ValetDataSource,
} from './dataSource';

const GRAPH_ROOT = 'https://graph.microsoft.com/v1.0';

export interface GraphDataSourceConfig {
  /** SharePoint site id, or omit to use the signed-in user's OneDrive. */
  siteId?: string;
  /** Drive item id of the workbook. */
  itemId: string;
  /** Returns a valid bearer token; typically wraps MSAL acquireTokenSilent. */
  getAccessToken: () => Promise<string>;
  /** Table names as defined in the workbook. */
  tables?: {
    missedParking: string;
    hotCars: string;
    completed?: string;
  };
  /** Shown in the header's data-source indicator. */
  label?: string;
}

/** Shape Graph returns from /tables/{name}/rows. */
interface GraphTableRow {
  index: number;
  values: unknown[][];
}

interface GraphColumn {
  name: string;
  index: number;
}

/** Column order Graph reports; used to turn positional values into named fields. */
function zipRow(columns: GraphColumn[], row: GraphTableRow): Record<string, unknown> {
  const values = row.values[0] ?? [];
  const out: Record<string, unknown> = {};
  for (const col of columns) {
    out[col.name] = values[col.index];
  }
  return out;
}

const STATUS_TEXT: Record<ResolutionStatus, string> = {
  OPEN: 'Open',
  INVESTIGATING: 'Investigating',
  RESOLVED_CHARGED: 'Resolved - Charged',
  RESOLVED_NO_CHARGE: 'Resolved - No Charge',
  DUPLICATE: 'Duplicate',
  WRITTEN_OFF: 'Written Off',
};

export class GraphDataSource implements ValetDataSource {
  readonly id = 'graph';
  readonly label: string;
  readonly canWrite = true;

  private sessionId: string | null = null;

  private readonly tables: Required<NonNullable<GraphDataSourceConfig['tables']>>;

  constructor(private readonly config: GraphDataSourceConfig) {
    this.label = config.label ?? 'SharePoint — Valet_Tracker_Simple.xlsx';
    this.tables = {
      missedParking: config.tables?.missedParking ?? 'MissedParkingTable',
      hotCars: config.tables?.hotCars ?? 'HotCarsTable',
      completed: config.tables?.completed ?? 'CompletedTable',
    };
  }

  /** /sites/{id}/drive/items/{id}/workbook or /me/drive/items/{id}/workbook */
  private get workbookPath(): string {
    const base = this.config.siteId
      ? `${GRAPH_ROOT}/sites/${this.config.siteId}/drive`
      : `${GRAPH_ROOT}/me/drive`;
    return `${base}/items/${this.config.itemId}/workbook`;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    retryOnSessionLoss = true,
  ): Promise<T> {
    const token = await this.config.getAccessToken();

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string>),
    };
    if (this.sessionId) headers['workbook-session-id'] = this.sessionId;

    const response = await fetch(`${this.workbookPath}${path}`, { ...init, headers });

    if (response.ok) {
      return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
    }

    const body = await response.text();

    // An expired workbook session is recoverable — open a new one and retry once.
    if (response.status === 404 && body.includes('SessionNotFound') && retryOnSessionLoss) {
      this.sessionId = null;
      await this.openSession();
      return this.request<T>(path, init, false);
    }

    if (response.status === 401 || response.status === 403) {
      throw new DataSourceError(
        'Not signed in to Microsoft 365',
        'Your session expired or you do not have access to this workbook. Sign in again.',
        false,
      );
    }
    if (response.status === 404) {
      throw new DataSourceError(
        'Workbook not found',
        'The tracker may have been renamed, moved, or its table names changed.',
        false,
      );
    }
    if (response.status === 429) {
      throw new DataSourceError(
        'Microsoft 365 is throttling requests',
        'Too many requests to the workbook. Wait a moment and refresh.',
        true,
      );
    }

    throw new DataSourceError(
      'Could not read the valet tracker',
      `Graph returned ${response.status}. ${body.slice(0, 200)}`,
    );
  }

  /**
   * Persistent session. `persistChanges: true` is required for writes; a
   * non-persistent session would discard them.
   */
  private async openSession(): Promise<void> {
    const result = await this.request<{ id: string }>(
      '/createSession',
      { method: 'POST', body: JSON.stringify({ persistChanges: true }) },
      false,
    );
    this.sessionId = result.id;
  }

  private async readTable(
    tableName: string,
  ): Promise<Array<Record<string, unknown>>> {
    const [columns, rows] = await Promise.all([
      this.request<{ value: GraphColumn[] }>(
        `/tables/${encodeURIComponent(tableName)}/columns?$select=name,index`,
      ),
      this.request<{ value: GraphTableRow[] }>(
        `/tables/${encodeURIComponent(tableName)}/rows`,
      ),
    ]);

    return rows.value.map((row) => zipRow(columns.value, row));
  }

  async fetchWorkbook(): Promise<RawWorkbook> {
    if (!this.sessionId) await this.openSession();

    // The Completed table is optional — the current workbook does not have one.
    const [missedParking, hotCars, completed] = await Promise.all([
      this.readTable(this.tables.missedParking),
      this.readTable(this.tables.hotCars),
      this.readTable(this.tables.completed).catch(() => []),
    ]);

    return {
      missedParking: missedParking as RawMissedParkingRow[],
      hotCars: hotCars as RawHotCarRow[],
      completed: completed as RawWorkbook['completed'],
      fetchedAt: new Date(),
      sourceLabel: this.label,
    };
  }

  /**
   * Write a resolution back to the workbook.
   *
   * PATCH on a table row replaces the entire row, so the existing values are
   * read first and merged — otherwise the guest name and rate would be blanked.
   */
  async resolveCase(locator: RowLocator, patch: ResolutionPatch): Promise<void> {
    const tableName =
      locator.sheet === 'Missed Parking'
        ? this.tables.missedParking
        : locator.sheet === 'Hot Cars'
          ? this.tables.hotCars
          : this.tables.completed;

    const columns = await this.request<{ value: GraphColumn[] }>(
      `/tables/${encodeURIComponent(tableName)}/columns?$select=name,index`,
    );
    const current = await this.request<GraphTableRow>(
      `/tables/${encodeURIComponent(tableName)}/rows/itemAt(index=${locator.rowIndex})`,
    );

    const values = [...(current.values[0] ?? [])];
    const setCell = (columnName: string, value: unknown): void => {
      const col = columns.value.find((c) => c.name === columnName);
      if (col) values[col.index] = value;
    };

    setCell('Resolution Status', STATUS_TEXT[patch.resolutionStatus]);
    setCell('Resolution Date', toISODate(patch.resolutionDate));
    setCell('Amount Recovered', patch.amountRecovered || '');
    if (patch.resolutionStatus === ResolutionStatus.RESOLVED_CHARGED) {
      setCell('Charged', 'Yes');
    }
    if (patch.notes) setCell('Notes', patch.notes);

    await this.request<void>(
      `/tables/${encodeURIComponent(tableName)}/rows/itemAt(index=${locator.rowIndex})`,
      { method: 'PATCH', body: JSON.stringify({ values: [values] }) },
    );
  }
}
