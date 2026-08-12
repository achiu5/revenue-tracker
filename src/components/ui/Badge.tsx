/**
 * Status badges.
 *
 * Every badge renders a dot plus a text label. Colour is a reinforcement, never
 * the carrier of meaning — which is what keeps the table readable for
 * colour-blind users and in print.
 */

import {
  CaseType,
  ChargeStatus,
  GuestStatus,
  ResolutionStatus,
  WorkState,
} from '@/types/case';

export type BadgeTone = 'neutral' | 'good' | 'warning' | 'serious' | 'critical' | 'outline';

interface BadgeProps {
  tone?: BadgeTone;
  /** Show the leading dot. Off for badges where the label alone is unambiguous. */
  dot?: boolean;
  children: React.ReactNode;
  title?: string;
}

export function Badge({ tone = 'neutral', dot = false, children, title }: BadgeProps) {
  return (
    <span className={`badge badge--${tone}`} title={title}>
      {dot && <span className="badge__dot" />}
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Semantic wrappers — one place decides what colour each state gets
// ---------------------------------------------------------------------------

const WORK_STATE_CONFIG: Record<WorkState, { label: string; tone: BadgeTone }> = {
  NEEDS_MATCH: { label: 'Needs match', tone: 'critical' },
  NEEDS_CHARGE: { label: 'Needs charge', tone: 'warning' },
  NEEDS_REVERSAL: { label: 'Needs reversal', tone: 'serious' },
  RESOLVED: { label: 'Resolved', tone: 'good' },
};

export function WorkStateBadge({ state }: { state: WorkState }) {
  const { label, tone } = WORK_STATE_CONFIG[state];
  return (
    <Badge tone={tone} dot>
      {label}
    </Badge>
  );
}

const RESOLUTION_CONFIG: Record<ResolutionStatus, { label: string; tone: BadgeTone }> = {
  OPEN: { label: 'Open', tone: 'warning' },
  INVESTIGATING: { label: 'Investigating', tone: 'serious' },
  RESOLVED_CHARGED: { label: 'Charged', tone: 'good' },
  RESOLVED_NO_CHARGE: { label: 'No charge due', tone: 'neutral' },
  DUPLICATE: { label: 'Duplicate', tone: 'neutral' },
  WRITTEN_OFF: { label: 'Written off', tone: 'critical' },
};

export function ResolutionBadge({ status }: { status: ResolutionStatus }) {
  const { label, tone } = RESOLUTION_CONFIG[status];
  return (
    <Badge tone={tone} dot>
      {label}
    </Badge>
  );
}

const GUEST_CONFIG: Record<GuestStatus, { label: string; tone: BadgeTone }> = {
  IN_HOUSE: { label: 'In house', tone: 'good' },
  // A departed guest is the reason a charge becomes hard to collect, so it
  // reads as a warning rather than as neutral information.
  CHECKED_OUT: { label: 'Checked out', tone: 'serious' },
  UNKNOWN: { label: 'Unknown', tone: 'outline' },
};

export function GuestStatusBadge({ status }: { status: GuestStatus }) {
  const { label, tone } = GUEST_CONFIG[status];
  return <Badge tone={tone}>{label}</Badge>;
}

const CHARGE_CONFIG: Record<ChargeStatus, { label: string; tone: BadgeTone }> = {
  CHARGED: { label: 'Charged', tone: 'good' },
  NOT_CHARGED: { label: 'Not charged', tone: 'outline' },
  REVERSED: { label: 'Reversed', tone: 'critical' },
  UNKNOWN: { label: 'Unknown', tone: 'outline' },
};

export function ChargeStatusBadge({ status }: { status: ChargeStatus }) {
  const { label, tone } = CHARGE_CONFIG[status];
  return <Badge tone={tone}>{label}</Badge>;
}

/**
 * Case type is identity, not status, so it borrows the series colour rather
 * than the status palette — the same blue/orange used in every chart.
 */
export function CaseTypeBadge({ type }: { type: CaseType }) {
  const isMissed = type === CaseType.MISSED_PARKING;
  return (
    <span className="badge badge--outline">
      <span
        className="badge__dot"
        style={{
          background: isMissed ? 'var(--series-missed)' : 'var(--series-hot)',
        }}
      />
      {isMissed ? 'Missed parking' : 'Hot ticket'}
    </span>
  );
}
