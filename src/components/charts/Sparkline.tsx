/**
 * Sparkline: a bare 2px line, no axes, no labels, no tooltip.
 *
 * It exists to give a KPI card directional context, not to be read for values.
 * Rendered as hand-written SVG rather than through Recharts — a chart library
 * for 30 points inside a card is all overhead.
 */

interface SparklineProps {
  values: number[];
  color?: string;
  width?: number;
  height?: number;
  /** Subtle area fill under the line. */
  fill?: boolean;
}

export function Sparkline({
  values,
  color = 'var(--accent)',
  width = 120,
  height = 24,
  fill = true,
}: SparklineProps) {
  if (values.length < 2) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  // A flat series would divide by zero; draw it as a centred line instead.
  const span = max - min || 1;

  const padding = 2;
  const usableHeight = height - padding * 2;
  const stepX = width / (values.length - 1);

  const points = values.map((value, i) => {
    const x = i * stepX;
    const y = padding + usableHeight - ((value - min) / span) * usableHeight;
    return [x, y] as const;
  });

  const line = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;

  const gradientId = `spark-${color.replace(/[^a-z0-9]/gi, '')}`;

  return (
    <svg
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{ display: 'block', overflow: 'visible' }}
    >
      {fill && (
        <>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.16} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#${gradientId})`} />
        </>
      )}
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {/* End marker: the current value is the one worth pointing at. */}
      <circle
        cx={points[points.length - 1][0]}
        cy={points[points.length - 1][1]}
        r={2}
        fill={color}
      />
    </svg>
  );
}
