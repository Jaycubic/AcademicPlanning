// src/components/planning/workspace/Sparkline.jsx
/**
 * Inline SVG sparkline for feedback trend — no library required.
 * Shows a polyline of up to 6 term averages.
 *
 * @param {{ points: number[], width?: number, height?: number, scaleMax?: number }} props
 */
export function Sparkline({ points = [], width = 120, height = 32, scaleMax = 5 }) {
  if (!points || points.length < 2) return null;

  const padX = 4;
  const padY = 4;
  const W = width - padX * 2;
  const H = height - padY * 2;

  const min = Math.min(...points, 0);
  const max = Math.max(...points, scaleMax);
  const range = max - min || 1;

  const coords = points.map((v, i) => {
    const x = padX + (i / (points.length - 1)) * W;
    const y = padY + H - ((v - min) / range) * H;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      style={{ display: 'inline-block', verticalAlign: 'middle' }}
    >
      <polyline
        points={coords.join(' ')}
        fill="none"
        stroke="#3182CE"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {points.map((v, i) => {
        const [x, y] = coords[i].split(',').map(Number);
        return (
          <circle key={i} cx={x} cy={y} r={2.5} fill="#3182CE" />
        );
      })}
    </svg>
  );
}
