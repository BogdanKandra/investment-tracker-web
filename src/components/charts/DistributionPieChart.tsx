import { useMemo } from "react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";
import type { CurrencySymbol } from "../../types";
import { formatCurrency } from "../../utils/currency";
import { pieTooltipStyle } from "./chartStyles";

export interface DistributionSlice {
  name: string;
  /** Value in the display currency. */
  value: number;
}

interface DistributionPieChartProps {
  slices: readonly DistributionSlice[];
  displayCurrency: CurrencySymbol;
  /** Larger slices shown on their own; the rest are summed as "Other". */
  maxSlices?: number;
  emptyText?: string;
}

const COLORS = [
  "#3b82f6",
  "#8b5cf6",
  "#06b6d4",
  "#f59e0b",
  "#ef4444",
  "#10b981",
  "#f97316",
  "#ec4899",
  "#6366f1",
  "#14b8a6",
];
const OTHER = "Other";
const OTHER_COLOR = "#64748b";

/** Slices summed by name, largest first, the smallest merged as "Other". */
function topSlices(
  slices: readonly DistributionSlice[],
  maxSlices: number
): DistributionSlice[] {
  const sums = new Map<string, number>();
  for (const s of slices) {
    if (s.value > 0) sums.set(s.name, (sums.get(s.name) ?? 0) + s.value);
  }
  const sorted = [...sums]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
  if (sorted.length <= maxSlices) return sorted;
  const rest = sorted.slice(maxSlices - 1);
  return [
    ...sorted.slice(0, maxSlices - 1),
    { name: OTHER, value: rest.reduce((s, r) => s + r.value, 0) },
  ];
}

/** A donut of values by category (e.g. sector), with a legend. */
export default function DistributionPieChart({
  slices,
  displayCurrency,
  maxSlices = 10,
  emptyText = "No data available",
}: DistributionPieChartProps) {
  const data = useMemo(() => topSlices(slices, maxSlices), [slices, maxSlices]);
  const total = data.reduce((s, d) => s + d.value, 0);
  const color = (name: string, i: number) =>
    name === OTHER ? OTHER_COLOR : COLORS[i % COLORS.length]!;
  const pct = (v: number) =>
    `${total > 0 ? ((v / total) * 100).toFixed(1) : "0.0"}%`;

  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[280px] text-muted text-sm">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      <div className="w-full sm:w-1/2 h-[240px]" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              outerRadius={95}
              innerRadius={55}
              stroke="transparent"
            >
              {data.map((d, i) => (
                <Cell key={d.name} fill={color(d.name, i)} />
              ))}
            </Pie>
            <Tooltip
              {...pieTooltipStyle}
              formatter={(value: number, name: string) => [
                `${formatCurrency(value, displayCurrency)} (${pct(value)})`,
                name,
              ]}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="w-full sm:w-1/2 space-y-1.5 text-sm">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ backgroundColor: color(d.name, i) }}
              aria-hidden="true"
            />
            <span className="text-white truncate" title={d.name}>
              {d.name}
            </span>
            <span className="ml-auto text-muted tabular-nums shrink-0">
              {pct(d.value)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
