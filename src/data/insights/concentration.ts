import type { SymbolGroup } from "./positions";

/**
 * Herfindahl-Hirschman index of the values' weights: the sum of squared
 * weights, from 1/n (n equal positions) to 1 (everything in one). 0 for no
 * positions.
 */
export function hhi(values: readonly number[]): number {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0) return 0;
  return values.reduce((s, v) => s + (Math.max(0, v) / total) ** 2, 0);
}

/** How many equal positions would give the same concentration (1 / HHI). */
export function effectiveHoldings(index: number): number {
  return index > 0 ? 1 / index : 0;
}

export interface ExposureRow {
  key: string;
  value: number;
  /** Share of the total, in %. */
  weight: number;
}

/** Values summed by key, largest first, with each key's share of the total. */
export function exposureBy<T>(
  items: readonly T[],
  key: (t: T) => string,
  value: (t: T) => number
): ExposureRow[] {
  const sums = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    sums.set(k, (sums.get(k) ?? 0) + value(item));
  }
  const total = [...sums.values()].reduce((s, v) => s + v, 0);
  return [...sums.entries()]
    .map(([k, v]) => ({
      key: k,
      value: v,
      weight: total > 0 ? (v / total) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value);
}

export interface ConcentrationWarning {
  kind: "position" | "currency";
  key: string;
  weight: number;
  limit: number;
}

/**
 * Positions (by symbol, ETFs excepted, as they are diversified already) and
 * currencies whose share is above the limits, in %.
 */
export function concentrationWarnings(
  groups: readonly SymbolGroup[],
  currencies: readonly ExposureRow[],
  limits: { positionPct: number; currencyPct: number }
): ConcentrationWarning[] {
  const warnings: ConcentrationWarning[] = [];
  const total = groups.reduce((s, g) => s + g.valueDisplay, 0);
  if (total > 0) {
    for (const g of groups) {
      if (g.assetClass === "ETF") continue;
      const weight = (g.valueDisplay / total) * 100;
      if (weight > limits.positionPct) {
        warnings.push({
          kind: "position",
          key: g.symbol,
          weight,
          limit: limits.positionPct,
        });
      }
    }
  }
  for (const c of currencies) {
    if (c.weight > limits.currencyPct) {
      warnings.push({
        kind: "currency",
        key: c.key,
        weight: c.weight,
        limit: limits.currencyPct,
      });
    }
  }
  return warnings.sort((a, b) => b.weight - a.weight);
}
