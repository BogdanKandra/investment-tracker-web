import type { CurrencySymbol, OhlcData } from "../../types";
import type { SymbolGroup } from "./positions";

export interface YearPeak {
  /** Highest daily high. */
  peak: number;
  /** Day of the first bar that reached it (as the bar's time). */
  peakDate: string;
}

/** The highest high of the bars, or null when there are none. */
export function yearPeak(bars: readonly OhlcData[]): YearPeak | null {
  let best: YearPeak | null = null;
  for (const b of bars) {
    if (!Number.isFinite(b.high)) continue;
    if (!best || b.high > best.peak) {
      best = { peak: b.high, peakDate: String(b.time) };
    }
  }
  return best;
}

export interface PeakRow {
  symbol: string;
  name: string;
  currency: CurrencySymbol;
  assetClass: string;
  /** Share of the securities' value, in %. */
  weight: number;
  /** Live price; null without one. */
  price: number | null;
  peak: number | null;
  peakDate: string | null;
  /** How far the price is below the peak, in % of the peak (0 at or above it). */
  distancePct: number | null;
  /** peak - price, in the security's currency (0 at or above it). */
  distanceAbs: number | null;
  atPeak: boolean;
  /** Well below its peak while its class is below target. */
  accumulate: boolean;
  /** Why there is no distance, when there is none. */
  reason: string | null;
}

/** A holding this far below its peak (in %) counts as an accumulate candidate. */
export const ACCUMULATE_MIN_DISTANCE_PCT = 10;

/**
 * Each holding's distance below its 52-week peak, furthest first. Holdings
 * without a live price or price history come last (by symbol). `peaks` has
 * null for a symbol whose history could not be loaded, and no entry while it
 * is still loading.
 */
export function peakDistances(
  groups: readonly SymbolGroup[],
  peaks: ReadonlyMap<string, YearPeak | null>,
  classesBelowTarget: ReadonlySet<string> = new Set(),
  accumulateMinPct = ACCUMULATE_MIN_DISTANCE_PCT
): PeakRow[] {
  const total = groups.reduce((s, g) => s + g.valueDisplay, 0);
  const rows = groups.map((g): PeakRow => {
    const base = {
      symbol: g.symbol,
      name: g.name,
      currency: g.currency,
      assetClass: g.assetClass,
      weight: total > 0 ? (g.valueDisplay / total) * 100 : 0,
      price: g.priceIsLive ? g.price : null,
    };
    const empty = {
      peak: null,
      peakDate: null,
      distancePct: null,
      distanceAbs: null,
      atPeak: false,
      accumulate: false,
    };
    if (!peaks.has(g.symbol)) {
      return { ...base, ...empty, reason: "Loading price history…" };
    }
    const p = peaks.get(g.symbol);
    if (!p) return { ...base, ...empty, reason: "No price history" };
    if (base.price === null) {
      return {
        ...base,
        ...empty,
        peak: p.peak,
        peakDate: p.peakDate,
        reason: "No live price",
      };
    }
    const distanceAbs = Math.max(0, p.peak - base.price);
    const distancePct = p.peak > 0 ? (distanceAbs / p.peak) * 100 : 0;
    return {
      ...base,
      peak: p.peak,
      peakDate: p.peakDate,
      distancePct,
      distanceAbs,
      atPeak: base.price >= p.peak,
      accumulate:
        distancePct >= accumulateMinPct && classesBelowTarget.has(g.assetClass),
      reason: null,
    };
  });
  return rows.sort((a, b) => {
    if (a.distancePct !== null && b.distancePct !== null) {
      return b.distancePct - a.distancePct;
    }
    if (a.distancePct !== null) return -1;
    if (b.distancePct !== null) return 1;
    return a.symbol.localeCompare(b.symbol);
  });
}
