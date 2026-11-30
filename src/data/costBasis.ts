import type { Transaction, BuyTransaction, SellTransaction } from "../types";
import { parseDate } from "../utils/dates";

/**
 * Average-cost bookkeeping for one symbol in one account, the method
 * Romanian brokers use (XTB and TradeVille withhold tax on average-cost
 * gains): each sell is costed at the average purchase price of the shares
 * held at that moment. Buy commissions are not part of the cost.
 */

/** Shares below this are treated as zero (float residue from fractional shares). */
const EPSILON = 1e-9;
const DAY_MS = 24 * 60 * 60 * 1000;

export type HoldingPeriod = "underOneYear" | "overOneYear";

export interface SellMatch {
  tx: SellTransaction;
  /** Shares actually matched against the position (less than tx.shares when overselling). */
  matchedShares: number;
  /** Average purchase cost of the matched shares, in the transaction currency. */
  costBasis: number;
  /**
   * Whether the oldest shares still held were bought at least 365 days
   * before the sell; null when nothing was held. Decides the rate brokers
   * withhold on the gain.
   */
  holdingPeriod: HoldingPeriod | null;
}

export interface AverageCostMatch {
  /** Shares held after all transactions. */
  shares: number;
  /** Total purchase cost of those shares. */
  cost: number;
  /** One entry per sell, in date order. */
  sells: SellMatch[];
}

/**
 * Replays buys and sells in date order (input order does not matter; other
 * types are ignored). Purchase dates are tracked oldest first, only to tell
 * how long the sold shares were held.
 */
export function matchAverageCost(
  transactions: readonly Transaction[]
): AverageCostMatch {
  const sorted = transactions
    .filter(
      (t): t is BuyTransaction | SellTransaction =>
        t.type === "Buy" || t.type === "Sell"
    )
    .sort((a, b) => parseDate(a.date).getTime() - parseDate(b.date).getTime());

  let shares = 0;
  let cost = 0;
  const purchases: { date: Date; shares: number }[] = [];
  const sells: SellMatch[] = [];

  for (const tx of sorted) {
    if (tx.type === "Buy") {
      shares += tx.shares;
      cost += tx.shares * tx.price;
      purchases.push({ date: parseDate(tx.date), shares: tx.shares });
      continue;
    }

    const sellDate = parseDate(tx.date);
    const oldest = purchases[0];
    const holdingPeriod: HoldingPeriod | null = oldest
      ? (sellDate.getTime() - oldest.date.getTime()) / DAY_MS >= 365
        ? "overOneYear"
        : "underOneYear"
      : null;

    const matchedShares = Math.min(tx.shares, shares);
    const costBasis = shares > EPSILON ? (cost / shares) * matchedShares : 0;
    shares -= matchedShares;
    cost -= costBasis;
    if (shares <= EPSILON) {
      shares = 0;
      cost = 0;
    }

    // Consume purchase dates oldest first, to know what is still held.
    let remaining = matchedShares;
    while (remaining > EPSILON && purchases.length > 0) {
      const p = purchases[0]!;
      const take = Math.min(p.shares, remaining);
      p.shares -= take;
      remaining -= take;
      if (p.shares <= EPSILON) purchases.shift();
    }
    if (shares === 0) purchases.length = 0;

    sells.push({ tx, matchedShares, costBasis, holdingPeriod });
  }

  return { shares, cost, sells };
}

export interface CostBasisResult {
  totalShares: number;
  totalCost: number;
  averageCost: number;
  /** Gain on sells at average cost, net of the tax withheld on them. */
  realizedPnL: number;
  /** Commissions paid on buys. */
  totalCommission: number;
  /** Income tax withheld on sells. */
  totalTaxWithheld: number;
}

/** Position, average cost and realized P&L for one symbol's transactions. */
export function computeCostBasis(
  transactions: readonly Transaction[]
): CostBasisResult {
  const { shares, cost, sells } = matchAverageCost(transactions);

  let totalCommission = 0;
  let totalTaxWithheld = 0;
  for (const t of transactions) {
    if (t.type === "Buy") totalCommission += t.commission;
    else if (t.type === "Sell") totalTaxWithheld += t.taxWithheld;
  }

  let realizedPnL = 0;
  for (const s of sells) {
    realizedPnL += s.matchedShares * s.tx.price - s.costBasis - s.tx.taxWithheld;
  }

  return {
    totalShares: shares,
    totalCost: cost,
    averageCost: shares > 0 ? cost / shares : 0,
    realizedPnL,
    totalCommission,
    totalTaxWithheld,
  };
}
