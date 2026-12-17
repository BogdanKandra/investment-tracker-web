import {
  holdingPeriodBetween,
  oneYearMark,
  type HoldingPeriod,
} from "../costBasis";
import { getTaxYear } from "../taxYears";
import type { Position, ToDisplay } from "./positions";

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export interface OneYearCrossing {
  position: Position;
  /** First day the position's sells count as held over one year. */
  crossesOn: Date;
  daysLeft: number;
  /** Rate withheld on a sell today and on or after `crossesOn`. */
  rateNow: number;
  rateAfter: number;
  /** Tax on selling the whole position at today's price, in its currency. */
  taxNow: number;
  taxAfter: number;
  /** taxNow - taxAfter, in the display currency. */
  savingDisplay: number;
  /** True when a year's rates are not configured (another year's are used). */
  isFallback: boolean;
}

/**
 * Positions with a gain whose oldest shares reach one year within
 * `windowDays`: waiting until then lowers the rate withheld on a sell. The
 * holding period of a sell is decided by the oldest shares still held, as
 * brokers (and the Taxes page) do. Needs a live price to know the gain.
 */
export function upcomingOneYearCrossings(
  positions: readonly Position[],
  today: Date,
  toDisplay: ToDisplay,
  windowDays = 90
): OneYearCrossing[] {
  const day = startOfDay(today);
  const result: OneYearCrossing[] = [];
  for (const p of positions) {
    if (!p.oldestOpen || !p.priceIsLive || p.unrealized <= 0) continue;
    if (holdingPeriodBetween(p.oldestOpen, day) === "overOneYear") continue;
    const crossesOn = oneYearMark(p.oldestOpen);
    const daysLeft = Math.round((crossesOn.getTime() - day.getTime()) / DAY_MS);
    if (daysLeft > windowDays) continue;
    const now = getTaxYear(day.getFullYear());
    const after = getTaxYear(crossesOn.getFullYear());
    const rateNow = now.rates.gainsAtSource.underOneYear;
    const rateAfter = after.rates.gainsAtSource.overOneYear;
    const taxNow = p.unrealized * rateNow;
    const taxAfter = p.unrealized * rateAfter;
    result.push({
      position: p,
      crossesOn,
      daysLeft,
      rateNow,
      rateAfter,
      taxNow,
      taxAfter,
      savingDisplay: toDisplay(taxNow - taxAfter, p.currency),
      isFallback: now.isFallback || after.isFallback,
    });
  }
  return result.sort((a, b) => a.daysLeft - b.daysLeft);
}

export interface LossCandidate {
  position: Position;
  /** Unrealized loss (negative), in the position's currency. */
  loss: number;
  lossDisplay: number;
  /** Loss as % of the purchase cost (negative). */
  lossPct: number;
  holdingPeriod: HoldingPeriod | null;
}

/**
 * Positions at a loss at the live price, largest loss first. Selling one
 * owes no tax at source, so it can fund rebalancing buys tax-free. Positions
 * without a live price are left out: at average cost they show no loss.
 */
export function lossHarvestCandidates(
  positions: readonly Position[],
  today: Date
): LossCandidate[] {
  const day = startOfDay(today);
  return positions
    .filter((p) => p.priceIsLive && p.unrealized < 0)
    .map((p) => ({
      position: p,
      loss: p.unrealized,
      lossDisplay: p.unrealizedDisplay,
      lossPct: p.cost > 0 ? (p.unrealized / p.cost) * 100 : 0,
      holdingPeriod: p.oldestOpen ? holdingPeriodBetween(p.oldestOpen, day) : null,
    }))
    .sort((a, b) => a.lossDisplay - b.lossDisplay);
}
