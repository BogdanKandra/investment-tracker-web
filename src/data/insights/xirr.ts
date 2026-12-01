import {
  dividendNet,
  type CurrencySymbol,
  type Holding,
  type SecurityTransaction,
} from "../../types";
import { parseDate } from "../../utils/dates";
import type { ToDisplay } from "./positions";

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_DAYS = 365;

/** Money in (positive) or out (negative) of the investor's pocket. */
export interface CashFlow {
  date: Date;
  amount: number;
}

function npv(rate: number, flows: readonly CashFlow[], t0: number): number {
  let sum = 0;
  for (const f of flows) {
    const years = (f.date.getTime() - t0) / DAY_MS / YEAR_DAYS;
    sum += f.amount / Math.pow(1 + rate, years);
  }
  return sum;
}

function npvDerivative(
  rate: number,
  flows: readonly CashFlow[],
  t0: number
): number {
  let sum = 0;
  for (const f of flows) {
    const years = (f.date.getTime() - t0) / DAY_MS / YEAR_DAYS;
    sum -= (years * f.amount) / Math.pow(1 + rate, years + 1);
  }
  return sum;
}

/**
 * Annual internal rate of return of dated cash flows (like Excel's XIRR):
 * the rate at which their present value is zero. Newton's method, falling
 * back to bisection. Null when there is no answer: flows all of one sign,
 * or all on one day.
 */
export function xirr(flows: readonly CashFlow[], guess = 0.1): number | null {
  const list = flows
    .filter((f) => f.amount !== 0)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  if (list.length < 2) return null;
  if (!list.some((f) => f.amount > 0) || !list.some((f) => f.amount < 0)) {
    return null;
  }
  const t0 = list[0]!.date.getTime();
  if (list[list.length - 1]!.date.getTime() === t0) return null;

  let rate = guess;
  for (let i = 0; i < 50; i++) {
    const f = npv(rate, list, t0);
    const df = npvDerivative(rate, list, t0);
    if (!Number.isFinite(f) || !Number.isFinite(df) || df === 0) break;
    let next = rate - f / df;
    if (next <= -1) next = (rate - 1) / 2;
    if (Math.abs(next - rate) < 1e-10) {
      if (Number.isFinite(next)) return next;
      break;
    }
    rate = next;
  }

  // Bisection: find a sign change, widening the upper bound.
  let lo = -0.999999;
  let hi = 1;
  let fLo = npv(lo, list, t0);
  let fHi = npv(hi, list, t0);
  while (Number.isFinite(fHi) && fLo * fHi > 0 && hi < 1e6) {
    hi *= 2;
    fHi = npv(hi, list, t0);
  }
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) {
    return null;
  }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid, list, t0);
    if (fMid === 0 || (hi - lo) / 2 < 1e-12) return mid;
    if (fLo * fMid < 0) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

/**
 * Cash flows of a security's transactions: buys (with commission) out, sells
 * (net of tax withheld) and dividends (net) in. Bonus shares cost nothing,
 * so they add no flow; their value counts at the end.
 */
export function securityFlows(
  txs: readonly SecurityTransaction[],
  convert: (amount: number, currency: CurrencySymbol) => number = (a) => a
): CashFlow[] {
  const flows: CashFlow[] = [];
  for (const tx of txs) {
    let amount: number;
    if (tx.type === "Buy") amount = -(tx.shares * tx.price + tx.commission);
    else if (tx.type === "Sell") amount = tx.shares * tx.price - tx.taxWithheld;
    else amount = dividendNet(tx);
    if (amount === 0) continue;
    flows.push({ date: parseDate(tx.date), amount: convert(amount, tx.currency) });
  }
  return flows;
}

export interface ReturnResult {
  /** The return to show: annual when the flows span a year or more, else for the period. */
  rate: number | null;
  /** False when `rate` is for a period shorter than a year (not annualised). */
  annualized: boolean;
  /** Everything received (including the current value) minus everything paid. */
  totalPnL: number;
  /** Everything paid in. */
  invested: number;
  spanDays: number;
}

/**
 * Money-weighted return of flows that end with `terminal` (the current
 * value) today. Spans under a year are not annualised: a few weeks' gain
 * compounded to a year would look absurd.
 */
export function moneyWeightedReturn(
  flows: readonly CashFlow[],
  terminal: number,
  today: Date
): ReturnResult {
  const all = [...flows];
  if (terminal !== 0) all.push({ date: today, amount: terminal });
  const totalPnL = all.reduce((s, f) => s + f.amount, 0);
  const invested = all.reduce((s, f) => s + Math.max(0, -f.amount), 0);
  if (all.length === 0) {
    return { rate: null, annualized: true, totalPnL, invested, spanDays: 0 };
  }
  const times = all.map((f) => f.date.getTime());
  const spanDays = (Math.max(...times) - Math.min(...times)) / DAY_MS;
  const r = xirr(all);
  const annualized = spanDays >= YEAR_DAYS;
  const rate =
    r === null
      ? null
      : annualized
        ? r
        : Math.pow(1 + r, spanDays / YEAR_DAYS) - 1;
  return { rate, annualized, totalPnL, invested, spanDays };
}

export interface HoldingReturn extends ReturnResult {
  symbol: string;
  name: string;
  currency: CurrencySymbol;
  closed: boolean;
  /** True when the current value uses the average cost (no live price). */
  valuedAtCost: boolean;
  totalPnLDisplay: number;
}

/** Money-weighted return of each holding, in its own currency. */
export function holdingReturns(
  holdings: readonly Holding[],
  prices: ReadonlyMap<string, number>,
  today: Date,
  toDisplay: ToDisplay
): HoldingReturn[] {
  return holdings.map((h) => {
    const live = prices.get(h.symbol);
    const terminal = h.isClosed ? 0 : h.totalShares * (live ?? h.averageCost);
    const result = moneyWeightedReturn(
      securityFlows(h.transactions),
      terminal,
      today
    );
    return {
      ...result,
      symbol: h.symbol,
      name: h.name,
      currency: h.currency,
      closed: h.isClosed,
      valuedAtCost: !h.isClosed && live === undefined,
      totalPnLDisplay: toDisplay(result.totalPnL, h.currency),
    };
  });
}

/**
 * Money-weighted return of the securities in the display currency, at
 * today's exchange rates. Cash and interest are left out.
 */
export function portfolioReturn(
  holdings: readonly Holding[],
  prices: ReadonlyMap<string, number>,
  today: Date,
  toDisplay: ToDisplay
): ReturnResult {
  const flows = holdings.flatMap((h) => securityFlows(h.transactions, toDisplay));
  let terminal = 0;
  for (const h of holdings) {
    if (h.isClosed) continue;
    const price = prices.get(h.symbol) ?? h.averageCost;
    terminal += toDisplay(h.totalShares * price, h.currency);
  }
  return moneyWeightedReturn(flows, terminal, today);
}
