/** Shared presentation helpers for the Insights page sections. */

export const card = "bg-card rounded-xl p-5 border border-white/5";

export const sectionTitle = "text-lg font-semibold text-white";

export const subTitle =
  "text-sm font-medium text-muted mb-3 uppercase tracking-wide";

/** Header cell classes for table columns. */
export const th = "py-2 px-3 text-xs text-muted uppercase tracking-wide";

export const td = "py-2.5 px-3 text-sm";

export const rowClass = "border-b border-white/5 hover:bg-white/5";

export const inputClass =
  "w-full bg-surface border border-white/10 text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500";

export const warningBox =
  "rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-300";

export const emptyState = "text-muted text-sm text-center py-6";

/** A share, e.g. "12.3%". */
export function fmtPct(n: number, decimals = 1): string {
  return `${n.toFixed(decimals)}%`;
}

/** Percentage points with a sign, e.g. "+3.2 pp". */
export function fmtPp(n: number): string {
  const rounded = Math.abs(n) < 0.05 ? 0 : n;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)} pp`;
}

/** A rate such as 0.06 as "6%". */
export function fmtRate(r: number): string {
  return `${+(r * 100).toFixed(2)}%`;
}
