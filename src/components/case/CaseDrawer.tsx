/**
 * Case detail drawer, with the resolution workflow.
 *
 * Resolving is the one write this application performs, so the form is
 * explicit about the financial consequence of each option: three of the four
 * terminal states recover $0, and picking the wrong one is how a recovery rate
 * quietly becomes fiction.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { DerivedCase } from '@/types/case';
import { DATA_QUALITY_LABELS, ResolutionStatus } from '@/types/case';
import { RESOLUTION_OPTIONS, useCases } from '@/hooks/useCases';
import { formatCurrency, parseMoney } from '@/utils/money';
import { formatFullDate, formatDays, today } from '@/utils/date';
import {
  Badge,
  CaseTypeBadge,
  ChargeStatusBadge,
  GuestStatusBadge,
  ResolutionBadge,
  WorkStateBadge,
} from '@/components/ui/Badge';
import { IconAlert, IconClose } from '@/components/ui/Icons';

interface CaseDrawerProps {
  case: DerivedCase | null;
  onClose: () => void;
}

export function CaseDrawer({ case: record, onClose }: CaseDrawerProps) {
  const { resolveCase, isMutating } = useCases();
  const [isResolving, setIsResolving] = useState(false);
  const [status, setStatus] = useState<ResolutionStatus>(ResolutionStatus.RESOLVED_CHARGED);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  const selectedOption = useMemo(
    () => RESOLUTION_OPTIONS.find((o) => o.value === status)!,
    [status],
  );

  // Reset the form whenever a different case is opened.
  useEffect(() => {
    if (!record) return;
    setIsResolving(false);
    setStatus(ResolutionStatus.RESOLVED_CHARGED);
    setAmount(record.amountAtRisk.toFixed(2));
    setNote('');
    setError(null);
  }, [record?.caseId]);

  // Focus management: trap entry into the drawer, restore on close.
  useEffect(() => {
    if (!record) return;
    previousFocus.current = document.activeElement as HTMLElement;
    closeRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previousFocus.current?.focus();
    };
  }, [record?.caseId, onClose]);

  if (!record) return null;

  const submit = async () => {
    const parsed = selectedOption.recovers ? (parseMoney(amount) ?? 0) : 0;
    if (selectedOption.recovers && parsed <= 0) {
      setError('Enter the amount that was charged to the folio.');
      return;
    }

    setError(null);
    try {
      await resolveCase(record.caseId, {
        resolutionStatus: status,
        resolutionDate: today(),
        amountRecovered: parsed,
        notes: note.trim() || undefined,
      });
      onClose();
    } catch {
      setError('Could not save. The tracker may be open for editing elsewhere.');
    }
  };

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`Case ${record.caseId}`}
      >
        <header className="drawer__header">
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--sp-2)',
                marginBottom: 4,
              }}
            >
              <CaseTypeBadge type={record.caseType} />
              <span className="cell-mono cell-muted">{record.caseId}</span>
            </div>
            <h2 style={{ fontSize: 'var(--text-md)' }} className="truncate">
              {record.displayName}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="btn btn--ghost btn--icon"
            onClick={onClose}
            aria-label="Close case detail"
          >
            <IconClose size={15} />
          </button>
        </header>

        <div className="drawer__body">
          {/* Headline figure first — the drawer answers "how much" before "what". */}
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 'var(--sp-3)',
              marginBottom: 'var(--sp-5)',
            }}
          >
            <div>
              <p className="eyebrow">
                {record.isUnresolved ? 'Amount at risk' : 'Original amount at risk'}
              </p>
              <p
                className="tabular"
                style={{
                  fontSize: 'var(--text-xl)',
                  fontWeight: 600,
                  letterSpacing: '-0.025em',
                }}
              >
                {formatCurrency(record.amountAtRisk)}
              </p>
            </div>
            {!record.isUnresolved && (
              <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
                <p className="eyebrow">Recovered</p>
                <p
                  className="tabular"
                  style={{
                    fontSize: 'var(--text-lg)',
                    fontWeight: 600,
                    color:
                      record.amountRecovered > 0
                        ? 'var(--status-good-text)'
                        : 'var(--ink-muted)',
                  }}
                >
                  {formatCurrency(record.amountRecovered)}
                </p>
              </div>
            )}
          </div>

          {record.qualityFlags.length > 0 && (
            <div
              style={{
                background: 'var(--status-warning-bg)',
                border: '1px solid transparent',
                borderRadius: 'var(--radius)',
                padding: 'var(--sp-3)',
                marginBottom: 'var(--sp-5)',
              }}
            >
              <p
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 'var(--text-xs)',
                  fontWeight: 600,
                  color: 'var(--status-warning-text)',
                  marginBottom: 'var(--sp-2)',
                }}
              >
                <IconAlert size={13} />
                Data quality
              </p>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: 'var(--sp-4)',
                  fontSize: 'var(--text-xs)',
                  color: 'var(--status-warning-text)',
                  display: 'grid',
                  gap: 2,
                }}
              >
                {record.qualityFlags.map((flag) => (
                  <li key={flag}>{DATA_QUALITY_LABELS[flag]}</li>
                ))}
              </ul>
            </div>
          )}

          <p className="section-heading">Case</p>
          <dl className="dl" style={{ marginBottom: 'var(--sp-6)' }}>
            <dt>Reported</dt>
            <dd className="tabular">{formatFullDate(record.dateReported)}</dd>

            <dt>{record.isUnresolved ? 'Days open' : 'Days to resolve'}</dt>
            <dd className="tabular">{formatDays(record.daysOpen)}</dd>

            <dt>Guest</dt>
            <dd>{record.guestName ?? <span className="cell-muted">Not recorded</span>}</dd>

            {record.caseType === 'HOT_TICKET' && (
              <>
                <dt>Fosse reservation</dt>
                <dd>
                  {record.reservationName ?? (
                    <span className="cell-muted">No match yet</span>
                  )}
                </dd>

                <dt>Ticket number</dt>
                <dd className="cell-mono">{record.ticketNumber ?? '—'}</dd>

                <dt>Vehicle</dt>
                <dd>{record.ticketName ?? '—'}</dd>
              </>
            )}

            <dt>Folio</dt>
            <dd className="cell-mono">
              {record.folio ?? <span className="cell-muted">Not matched</span>}
            </dd>

            <dt>Rate</dt>
            <dd className="tabular">{formatCurrency(record.rate)}</dd>

            <dt>Tax</dt>
            <dd className="tabular">{formatCurrency(record.tax)}</dd>
          </dl>

          <p className="section-heading">Status</p>
          <dl className="dl" style={{ marginBottom: 'var(--sp-6)' }}>
            <dt>Resolution</dt>
            <dd>
              <ResolutionBadge status={record.resolutionStatus} />
            </dd>

            <dt>Guest status</dt>
            <dd>
              <GuestStatusBadge status={record.guestStatus} />
            </dd>

            <dt>Charge</dt>
            <dd>
              <ChargeStatusBadge status={record.chargeStatus} />
            </dd>

            {record.isUnresolved && (
              <>
                <dt>Action needed</dt>
                <dd>
                  <WorkStateBadge state={record.workState} />
                </dd>

                <dt>Priority</dt>
                <dd>
                  <Badge tone={record.priorityScore >= 70 ? 'critical' : 'neutral'}>
                    {record.priorityScore} / 100
                  </Badge>
                </dd>
              </>
            )}

            {record.resolutionDate && (
              <>
                <dt>Resolved on</dt>
                <dd className="tabular">{formatFullDate(record.resolutionDate)}</dd>
              </>
            )}
          </dl>

          {record.notes && (
            <>
              <p className="section-heading">Notes</p>
              <p
                style={{
                  fontSize: 'var(--text-sm)',
                  color: 'var(--ink-secondary)',
                  marginBottom: 'var(--sp-6)',
                }}
              >
                {record.notes}
              </p>
            </>
          )}

          <p className="section-heading">Source</p>
          <dl className="dl">
            <dt>Sheet</dt>
            <dd>{record.source.sheet}</dd>
            <dt>Row</dt>
            <dd className="tabular">{record.source.rowIndex + 2}</dd>
          </dl>

          {isResolving && (
            <div style={{ marginTop: 'var(--sp-6)' }}>
              <p className="section-heading">Resolve this case</p>

              <div style={{ display: 'grid', gap: 'var(--sp-2)' }}>
                {RESOLUTION_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    style={{
                      display: 'flex',
                      gap: 'var(--sp-3)',
                      padding: 'var(--sp-3)',
                      border: `1px solid ${
                        status === option.value ? 'var(--accent)' : 'var(--border)'
                      }`,
                      borderRadius: 'var(--radius)',
                      cursor: 'pointer',
                      background:
                        status === option.value ? 'var(--accent-subtle)' : 'transparent',
                    }}
                  >
                    <input
                      type="radio"
                      name="resolution"
                      checked={status === option.value}
                      onChange={() => setStatus(option.value)}
                      style={{ marginTop: 3 }}
                    />
                    <span>
                      <span
                        style={{
                          display: 'block',
                          fontSize: 'var(--text-sm)',
                          fontWeight: 500,
                        }}
                      >
                        {option.label}
                      </span>
                      <span
                        style={{
                          display: 'block',
                          fontSize: 'var(--text-xs)',
                          color: 'var(--ink-muted)',
                          marginTop: 2,
                        }}
                      >
                        {option.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>

              {selectedOption.recovers && (
                <label style={{ display: 'grid', gap: 4, marginTop: 'var(--sp-4)' }}>
                  <span className="eyebrow">Amount recovered</span>
                  <input
                    className="input"
                    value={amount}
                    inputMode="decimal"
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
              )}

              <label style={{ display: 'grid', gap: 4, marginTop: 'var(--sp-4)' }}>
                <span className="eyebrow">Resolution note (optional)</span>
                <input
                  className="input"
                  value={note}
                  placeholder="How was this resolved?"
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>

              {error && (
                <p
                  role="alert"
                  style={{
                    marginTop: 'var(--sp-3)',
                    fontSize: 'var(--text-xs)',
                    color: 'var(--status-critical-text)',
                  }}
                >
                  {error}
                </p>
              )}
            </div>
          )}
        </div>

        {record.isUnresolved && (
          <footer className="drawer__footer">
            {isResolving ? (
              <>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setIsResolving(false)}
                  disabled={isMutating}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={submit}
                  disabled={isMutating}
                >
                  {isMutating ? 'Saving…' : 'Save resolution'}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setIsResolving(true)}
              >
                Resolve case
              </button>
            )}
          </footer>
        )}
      </aside>
    </>
  );
}
