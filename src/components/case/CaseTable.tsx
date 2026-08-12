/**
 * The case table.
 *
 * One table serves both the work queue and the completed history: columns are
 * declared per-view and cells render "—" where a field does not apply to a case
 * type, so a hot ticket and a missed-parking row can sit in the same grid
 * without either looking broken.
 */

import { useCallback, type ReactNode } from 'react';
import type { DerivedCase } from '@/types/case';
import { SortKey } from '@/hooks/useSortableTable';
import { formatCurrency } from '@/utils/money';
import { formatShortDate } from '@/utils/date';
import {
  CaseTypeBadge,
  GuestStatusBadge,
  ResolutionBadge,
  WorkStateBadge,
} from '@/components/ui/Badge';
import { IconAlert, IconArrowDown, IconArrowUp } from '@/components/ui/Icons';

export type ColumnId =
  | 'type'
  | 'date'
  | 'age'
  | 'name'
  | 'reservation'
  | 'ticket'
  | 'folio'
  | 'rate'
  | 'tax'
  | 'amount'
  | 'guest'
  | 'work'
  | 'status'
  | 'resolved'
  | 'recovered'
  | 'notes';

interface ColumnDef {
  id: ColumnId;
  header: string;
  numeric?: boolean;
  /** Sort key applied when the header is clicked. */
  sort?: SortKey;
  /** Reverse sort key, applied on a second click. */
  sortAlt?: SortKey;
  width?: string;
}

const COLUMNS: Record<ColumnId, ColumnDef> = {
  type: { id: 'type', header: 'Type', sort: SortKey.CASE_TYPE, width: '132px' },
  date: { id: 'date', header: 'Date', sort: SortKey.OLDEST, sortAlt: SortKey.NEWEST, width: '76px' },
  age: { id: 'age', header: 'Open', numeric: true, sort: SortKey.OLDEST, width: '78px' },
  name: { id: 'name', header: 'Guest / Ticket', sort: SortKey.NAME },
  reservation: { id: 'reservation', header: 'Fosse reservation' },
  ticket: { id: 'ticket', header: 'Ticket #', width: '104px' },
  folio: { id: 'folio', header: 'Folio', width: '96px' },
  rate: { id: 'rate', header: 'Rate', numeric: true, width: '72px' },
  tax: { id: 'tax', header: 'Tax', numeric: true, width: '68px' },
  amount: {
    id: 'amount',
    header: 'At risk',
    numeric: true,
    sort: SortKey.AMOUNT_DESC,
    sortAlt: SortKey.AMOUNT_ASC,
    width: '88px',
  },
  guest: { id: 'guest', header: 'Guest', width: '104px' },
  work: { id: 'work', header: 'Action needed', width: '132px' },
  status: { id: 'status', header: 'Status', width: '124px' },
  resolved: { id: 'resolved', header: 'Resolved', sort: SortKey.RESOLVED_RECENT, width: '84px' },
  recovered: { id: 'recovered', header: 'Recovered', numeric: true, width: '96px' },
  notes: { id: 'notes', header: 'Notes' },
};

/**
 * Age emphasis via weight and a hairline marker rather than a coloured row.
 * A table where a third of the rows are red is a table nobody scans.
 */
function ageClass(days: number | null): string {
  if (days == null) return '';
  if (days >= 15) return 'age-cell--critical';
  if (days >= 8) return 'age-cell--hot';
  if (days >= 4) return 'age-cell--warm';
  return '';
}

function AgeCell({ days }: { days: number | null }) {
  if (days == null) {
    return <span className="cell-muted">—</span>;
  }
  return (
    <span className={`age-cell ${ageClass(days)}`}>
      <span className="age-cell__bar" />
      {days}d
    </span>
  );
}

/** Renders "—" in muted ink instead of an empty cell, so blanks read as intentional. */
function Blank() {
  return <span className="cell-muted">—</span>;
}

function renderCell(column: ColumnId, c: DerivedCase): ReactNode {
  switch (column) {
    case 'type':
      return <CaseTypeBadge type={c.caseType} />;

    case 'date':
      return c.dateReported ? (
        <span className="tabular">{formatShortDate(c.dateReported)}</span>
      ) : (
        <Blank />
      );

    case 'age':
      return <AgeCell days={c.daysOpen} />;

    case 'name':
      return (
        <span className="cell-stack">
          <span className="cell-primary truncate">
            {c.displayName}
            {c.hasQualityIssue && (
              <span
                title="This record has data-quality flags"
                style={{
                  color: 'var(--status-warning)',
                  marginLeft: 6,
                  verticalAlign: 'middle',
                  display: 'inline-flex',
                }}
              >
                <IconAlert size={12} />
              </span>
            )}
          </span>
          {c.ticketName && c.ticketName !== c.displayName && (
            <span className="cell-sub truncate">{c.ticketName}</span>
          )}
        </span>
      );

    case 'reservation':
      return c.reservationName ? (
        <span className="truncate">{c.reservationName}</span>
      ) : (
        <Blank />
      );

    case 'ticket':
      return c.ticketNumber ? (
        <span className="cell-mono">{c.ticketNumber}</span>
      ) : (
        <Blank />
      );

    case 'folio':
      return c.folio ? <span className="cell-mono">{c.folio}</span> : <Blank />;

    case 'rate':
      return <span className="tabular">{formatCurrency(c.rate)}</span>;

    case 'tax':
      return <span className="tabular">{formatCurrency(c.tax)}</span>;

    case 'amount':
      return (
        <span className="tabular" style={{ fontWeight: 500 }}>
          {formatCurrency(c.amountAtRisk)}
        </span>
      );

    case 'guest':
      return <GuestStatusBadge status={c.guestStatus} />;

    case 'work':
      return <WorkStateBadge state={c.workState} />;

    case 'status':
      return <ResolutionBadge status={c.resolutionStatus} />;

    case 'resolved':
      return c.resolutionDate ? (
        <span className="tabular">{formatShortDate(c.resolutionDate)}</span>
      ) : (
        <Blank />
      );

    case 'recovered':
      return c.amountRecovered > 0 ? (
        <span className="tabular" style={{ color: 'var(--status-good-text)', fontWeight: 500 }}>
          {formatCurrency(c.amountRecovered)}
        </span>
      ) : (
        <span className="tabular cell-muted">$0.00</span>
      );

    case 'notes':
      return c.notes ? (
        <span className="truncate cell-muted" title={c.notes}>
          {c.notes}
        </span>
      ) : (
        <Blank />
      );
  }
}

interface CaseTableProps {
  cases: DerivedCase[];
  columns: ColumnId[];
  onRowClick?: (c: DerivedCase) => void;
  selectedId?: string | null;
  sortKey?: SortKey;
  onSortChange?: (key: SortKey) => void;
}

export function CaseTable({
  cases,
  columns,
  onRowClick,
  selectedId,
  sortKey,
  onSortChange,
}: CaseTableProps) {
  const handleHeaderClick = useCallback(
    (def: ColumnDef) => {
      if (!def.sort || !onSortChange) return;
      // Second click on the same column flips to the alternate direction.
      onSortChange(sortKey === def.sort && def.sortAlt ? def.sortAlt : def.sort);
    },
    [sortKey, onSortChange],
  );

  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {columns.map((id) => {
              const def = COLUMNS[id];
              const sortable = Boolean(def.sort && onSortChange);
              const isActive = sortKey === def.sort || sortKey === def.sortAlt;

              return (
                <th
                  key={id}
                  className={`${def.numeric ? 'is-numeric' : ''} ${
                    sortable ? 'is-sortable' : ''
                  }`}
                  style={def.width ? { width: def.width } : undefined}
                  onClick={sortable ? () => handleHeaderClick(def) : undefined}
                  aria-sort={
                    isActive
                      ? sortKey === def.sortAlt
                        ? 'descending'
                        : 'ascending'
                      : undefined
                  }
                >
                  {def.header}
                  {isActive && (
                    <span className="table__sort-icon">
                      {sortKey === def.sortAlt ? (
                        <IconArrowDown size={11} />
                      ) : (
                        <IconArrowUp size={11} />
                      )}
                    </span>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>

        <tbody>
          {cases.map((c) => (
            <tr
              key={c.caseId}
              className={`${onRowClick ? 'is-clickable' : ''} ${
                selectedId === c.caseId ? 'is-selected' : ''
              }`}
              onClick={onRowClick ? () => onRowClick(c) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onRowClick(c);
                      }
                    }
                  : undefined
              }
            >
              {columns.map((id) => (
                <td key={id} className={COLUMNS[id].numeric ? 'is-numeric' : ''}>
                  {renderCell(id, c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
