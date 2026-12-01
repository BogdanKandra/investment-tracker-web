import type { Holding } from "../../types";
import { parseDate, toChartDate } from "../../utils/dates";

export interface TradePricePoint {
  /** YYYY-MM-DD */
  time: string;
  /** Share-weighted average price of that day's buys and sells. */
  value: number;
}

/**
 * The holding's own trade prices, one point per day, for when no market
 * price history exists (e.g. a delisted stock). Bonus shares (bought at
 * price 0) are left out so they don't pull the line to zero.
 */
export function tradePricePoints(holding: Holding): TradePricePoint[] {
  const byDay = new Map<string, { shares: number; amount: number }>();
  const trades = holding.transactions
    .filter(
      (t) =>
        (t.type === "Buy" || t.type === "Sell") && t.price > 0 && t.shares > 0
    )
    .sort((a, b) => parseDate(a.date).getTime() - parseDate(b.date).getTime());
  for (const t of trades) {
    const day = toChartDate(t.date);
    const e = byDay.get(day) ?? { shares: 0, amount: 0 };
    e.shares += t.shares;
    e.amount += t.shares * t.price;
    byDay.set(day, e);
  }
  return [...byDay].map(([time, e]) => ({ time, value: e.amount / e.shares }));
}
