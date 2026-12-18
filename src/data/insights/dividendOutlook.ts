import {
  dividendNet,
  type Account,
  type CurrencySymbol,
  type DividendTransaction,
  type PortfolioData,
} from "../../types";
import { parseDate } from "../../utils/dates";
import {
  getCountryFromSymbol,
  w8benPeriodsFor,
  W8BEN_POST_TREATY_RATE,
  W8BEN_PRE_TREATY_RATE,
} from "../taxCalculator";
import type { Position, ToDisplay } from "./positions";

const DAY_MS = 24 * 60 * 60 * 1000;
const EPSILON = 1e-9;

interface Trade {
  date: Date;
  /** Shares added (buy) or removed (sell). */
  delta: number;
}

/**
 * Shares a dividend was paid on: those held the day before the payment.
 * The ex-dividend date isn't recorded, so shares bought or sold between it
 * and the payment skew this. If everything was sold before the payment, the
 * last shares held are used; with no earlier trades, the recorded shares.
 */
function sharesPaidOn(
  trades: readonly Trade[],
  paid: Date,
  recorded: number
): number {
  let held = 0;
  let lastHeld = 0;
  for (const t of trades) {
    if (t.date >= paid) break;
    held += t.delta;
    if (held > EPSILON) lastHeld = held;
  }
  if (held > EPSILON) return held;
  return lastHeld > EPSILON ? lastHeld : recorded;
}

/**
 * The amount a dividend paid per share. Dividends are usually recorded as
 * 1 share at the total amount, so the total is spread over the shares held
 * then; one recorded with its real share count already has it.
 */
function perShareAmount(
  tx: DividendTransaction,
  trades: readonly Trade[]
): number {
  if (tx.shares !== 1) return tx.price;
  const shares = sharesPaidOn(trades, parseDate(tx.date), tx.shares);
  return (tx.shares * tx.price) / shares;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Dividends of the last 12 months: after this day a year ago, up to today. */
function inTrailingYear(date: string, today: Date): boolean {
  const day = startOfDay(today);
  const from = new Date(day.getFullYear() - 1, day.getMonth(), day.getDate());
  const d = parseDate(date);
  return d > from && d <= day;
}

export interface DividendOutlookRow {
  account: string;
  symbol: string;
  name: string;
  currency: CurrencySymbol;
  /** Payments in the last 12 months. */
  payments: number;
  grossT12m: number;
  netT12m: number;
  /**
   * Sum of the per-share amounts paid in the last 12 months; a payment
   * recorded as 1 share at the total is spread over the shares held then.
   */
  perShareT12m: number;
  shares: number;
  /** The last 12 months' per-share amounts on the shares held now. */
  projectedGross: number;
  /** projectedGross less tax and charges at the last 12 months' ratio. */
  projectedNet: number;
  projectedGrossDisplay: number;
  projectedNetDisplay: number;
  /** Trailing dividend per share / price, in %; null without a price. */
  yieldPct: number | null;
  isUs: boolean;
}

export interface DividendOutlook {
  rows: DividendOutlookRow[];
  totals: {
    /** Every dividend received in the last 12 months (also from holdings since sold). */
    receivedGrossT12m: number;
    receivedNetT12m: number;
    projectedGross: number;
    projectedNet: number;
    /** Projected gross / value of the securities held, in %. */
    yieldPct: number;
  };
}

/**
 * Dividend income of the last 12 months and what the current holdings
 * would pay over the next 12 if each pays the same per share again.
 * Amounts in totals are in the display currency.
 */
export function dividendOutlook(
  accounts: readonly Account[],
  positions: readonly Position[],
  today: Date,
  toDisplay: ToDisplay
): DividendOutlook {
  let receivedGrossT12m = 0;
  let receivedNetT12m = 0;
  for (const acct of accounts) {
    for (const tx of acct.transactions) {
      if (tx.type !== "Dividend" || !inTrailingYear(tx.date, today)) continue;
      receivedGrossT12m += toDisplay(tx.shares * tx.price, tx.currency);
      receivedNetT12m += toDisplay(dividendNet(tx), tx.currency);
    }
  }

  const rows: DividendOutlookRow[] = [];
  for (const p of positions) {
    let payments = 0;
    let grossT12m = 0;
    let netT12m = 0;
    let perShareT12m = 0;
    let isin: string | undefined;
    let country: string | undefined;
    const trades: Trade[] = [];
    for (const tx of p.holding.transactions) {
      if (tx.type === "Buy" || tx.type === "Sell") {
        const delta = tx.type === "Buy" ? tx.shares : -tx.shares;
        trades.push({ date: parseDate(tx.date), delta });
      }
    }
    trades.sort((a, b) => a.date.getTime() - b.date.getTime());
    for (const tx of p.holding.transactions) {
      isin ??= tx.isin;
      country ??= tx.country;
      if (tx.type !== "Dividend" || !inTrailingYear(tx.date, today)) continue;
      payments++;
      grossT12m += tx.shares * tx.price;
      netT12m += dividendNet(tx);
      perShareT12m += perShareAmount(tx, trades);
    }
    if (payments === 0) continue;
    const projectedGross = perShareT12m * p.shares;
    const projectedNet =
      grossT12m > 0 ? projectedGross * (netT12m / grossT12m) : projectedGross;
    rows.push({
      account: p.account,
      symbol: p.symbol,
      name: p.name,
      currency: p.currency,
      payments,
      grossT12m,
      netT12m,
      perShareT12m,
      shares: p.shares,
      projectedGross,
      projectedNet,
      projectedGrossDisplay: toDisplay(projectedGross, p.currency),
      projectedNetDisplay: toDisplay(projectedNet, p.currency),
      yieldPct: p.priceIsLive && p.price > 0 ? (perShareT12m / p.price) * 100 : null,
      isUs: getCountryFromSymbol(p.symbol, p.currency, isin, country) === "USA",
    });
  }
  rows.sort((a, b) => b.projectedGrossDisplay - a.projectedGrossDisplay);

  const securities = positions.reduce((s, p) => s + p.valueDisplay, 0);
  const projectedGross = rows.reduce((s, r) => s + r.projectedGrossDisplay, 0);
  return {
    rows,
    totals: {
      receivedGrossT12m,
      receivedNetT12m,
      projectedGross,
      projectedNet: rows.reduce((s, r) => s + r.projectedNetDisplay, 0),
      yieldPct: securities > 0 ? (projectedGross / securities) * 100 : 0,
    },
  };
}

export interface W8benAlert {
  /** Accounts the form (or lack of one) applies to. */
  accounts: string[];
  status: "expired" | "expiring" | "missing";
  /** Last day of the latest form; null when there is none. */
  validUntil: Date | null;
  /** Days until validUntil (negative once expired); null without a form. */
  daysLeft: number | null;
  /** Projected US dividends of those accounts, gross, in the display currency. */
  usProjectedGross: number;
  /** Extra US tax a year without a valid form (30% instead of 10%). */
  extraTaxPerYear: number;
}

/**
 * Accounts whose W-8BEN has run out, runs out within `warnDays`, or that
 * have US dividends but no form on file. Accounts sharing the same form
 * (the portfolio-wide one) are reported together.
 */
export function w8benAlerts(
  portfolio: PortfolioData,
  accounts: readonly Account[],
  outlook: readonly DividendOutlookRow[],
  today: Date,
  warnDays = 90
): W8benAlert[] {
  const day = startOfDay(today);
  const extraRate = W8BEN_PRE_TREATY_RATE - W8BEN_POST_TREATY_RATE;
  const byKey = new Map<string, W8benAlert>();

  for (const acct of accounts) {
    const usGross = outlook
      .filter((r) => r.account === acct.account_name && r.isUs)
      .reduce((s, r) => s + r.projectedGrossDisplay, 0);
    const periods = w8benPeriodsFor(acct, portfolio);
    let status: W8benAlert["status"] | null = null;
    let validUntil: Date | null = null;
    let daysLeft: number | null = null;
    if (periods.length === 0) {
      if (usGross > 0) status = "missing";
    } else {
      validUntil = periods.reduce(
        (max, p) => (p.validUntil > max ? p.validUntil : max),
        periods[0]!.validUntil
      );
      daysLeft = Math.round((validUntil.getTime() - day.getTime()) / DAY_MS);
      if (day > validUntil) status = "expired";
      else if (daysLeft <= warnDays) status = "expiring";
    }
    if (!status) continue;
    const key = `${status}|${validUntil?.getTime() ?? ""}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.accounts.push(acct.account_name);
      existing.usProjectedGross += usGross;
      existing.extraTaxPerYear += usGross * extraRate;
    } else {
      byKey.set(key, {
        accounts: [acct.account_name],
        status,
        validUntil,
        daysLeft,
        usProjectedGross: usGross,
        extraTaxPerYear: usGross * extraRate,
      });
    }
  }
  return [...byKey.values()];
}
