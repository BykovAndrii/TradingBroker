// Simple line chart in SVG: daily closing prices, lowest and highest price on the right,
// first and last date below.

import type { PriceHistory } from "../api/types";
import { date, money } from "../lib/format";

const WIDTH = 720;
const HEIGHT = 240;
const PAD = { left: 4, right: 64, top: 14, bottom: 28 };

export function PriceChart({ history }: { history: PriceHistory }) {
  const points = history.points;
  if (points.length < 2) return null;

  const prices = points.map((point) => point.price);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const span = high - low || 1;
  const x = (index: number) => PAD.left + (index * (WIDTH - PAD.left - PAD.right)) / (points.length - 1);
  const y = (price: number) => PAD.top + ((high - price) / span) * (HEIGHT - PAD.top - PAD.bottom);

  const line = points.map((point, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(point.price).toFixed(1)}`).join(" ");
  const bottom = HEIGHT - PAD.bottom;
  const area = `${line} L${x(points.length - 1).toFixed(1)},${bottom} L${x(0).toFixed(1)},${bottom} Z`;

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const direction = last.price >= first.price ? "up" : "down";

  return (
    <figure className={`chart chart-${direction}`} data-testid="price-chart">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`${history.ticker} closing prices from ${date(first.date)} to ${date(last.date)}: ${money(first.price)} to ${money(last.price)}`}
      >
        <line className="chart-grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(high)} y2={y(high)} />
        <line className="chart-grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(low)} y2={y(low)} />
        <path className="chart-area" d={area} />
        <path className="chart-line" d={line} />
        <circle className="chart-dot" cx={x(points.length - 1)} cy={y(last.price)} r="4" />
        <text className="chart-label" x={WIDTH - PAD.right + 8} y={y(high) + 4}>
          {money(high)}
        </text>
        <text className="chart-label" x={WIDTH - PAD.right + 8} y={y(low) + 4}>
          {money(low)}
        </text>
        <text className="chart-label" x={PAD.left} y={HEIGHT - 6}>
          {date(first.date)}
        </text>
        <text className="chart-label" x={WIDTH - PAD.right} y={HEIGHT - 6} textAnchor="end">
          {date(last.date)}
        </text>
      </svg>
    </figure>
  );
}
