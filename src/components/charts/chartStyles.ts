/** Shared Recharts Tooltip styling, matching the dark card background. */
export const tooltipStyle = {
  contentStyle: {
    backgroundColor: "#1f2937",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: "8px",
    color: "#f1f5f9",
  },
};

/**
 * Tooltip styling for pie charts. Pie slices give Recharts no series color,
 * so tooltip rows would fall back to black text; force a light color instead.
 */
export const pieTooltipStyle = {
  ...tooltipStyle,
  itemStyle: { color: "#f1f5f9" },
};
