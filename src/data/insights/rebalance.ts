import type {
  CurrencySymbol,
  ExchangeRates,
  WatchlistItem,
} from "../../types";
import {
  holdingPeriodBetween,
  oneYearMark,
  type HoldingPeriod,
} from "../costBasis";
import { ASSET_CLASSES, CASH_CLASS, getAssetClass } from "../assetClass";
import { getTaxYear } from "../taxYears";
import { toRonAtYearlyRate } from "../taxCalculator";
import { targetsSum } from "../investmentPlan";
import {
  groupBySymbol,
  type Position,
  type SymbolGroup,
  type ToDisplay,
} from "./positions";

/** Amounts below this (in the display currency) are treated as zero. */
const EPS = 1e-6;

const KNOWN_CLASSES: ReadonlySet<string> = new Set(ASSET_CLASSES);

/**
 * Spreads `budget` over `gaps` so the largest gaps shrink first: finds a
 * level L with sum(max(0, gap - L)) = budget and gives each gap what is above
 * L. Negative gaps get nothing. When the budget covers every gap, each gets
 * its full gap (the rest of the budget is left over for the caller).
 */
export function waterFill(gaps: readonly number[], budget: number): number[] {
  const positive = gaps.map((g) => Math.max(0, g));
  const total = positive.reduce((s, g) => s + g, 0);
  if (budget <= 0) return positive.map(() => 0);
  if (budget >= total) return positive;

  const sorted = [...positive].sort((a, b) => b - a);
  let prefix = 0;
  let level = 0;
  for (let k = 0; k < sorted.length; k++) {
    prefix += sorted[k]!;
    level = (prefix - budget) / (k + 1);
    const next = sorted[k + 1] ?? 0;
    if (level >= next) break;
  }
  level = Math.max(0, level);
  return positive.map((g) => Math.max(0, g - level));
}

export type PlanMode = "contribute" | "rebalance";

export interface PlanInput {
  positions: readonly Position[];
  /** Cash in the accounts, in the display currency. */
  cash: number;
  /** Target % per asset class. */
  targets: Readonly<Record<string, number>>;
  /** New money to invest, in the display currency. */
  contribution: number;
  mode: PlanMode;
  /** Classes further than this from target (percentage points) go first. */
  driftThresholdPp: number;
  today: Date;
  rates: ExchangeRates;
  toDisplay: ToDisplay;
  /** Watchlist symbols are suggested for classes with nothing held yet. */
  watchlist?: readonly WatchlistItem[];
}

export interface ClassRow {
  assetClass: string;
  /** Normalised target, in % (targets that don't add up to 100 are scaled). */
  targetPct: number;
  currentValue: number;
  currentPct: number;
  /** Current minus target, in percentage points. */
  driftPp: number;
  outOfBand: boolean;
  buy: number;
  sell: number;
  valueAfter: number;
  pctAfter: number;
  /** True when the class gets money but nothing in it is held yet. */
  noHoldings: boolean;
}

export interface SellTaxEstimate {
  holdingPeriod: HoldingPeriod | null;
  /** Rate withheld at source, or null when nothing is held. */
  rate: number | null;
  gain: number;
  tax: number;
  taxRon: number;
  taxDisplay: number;
  year: number;
  /** True when the year's rates are not configured (another year's are used). */
  isFallback: boolean;
  /** When the position starts counting as held over one year, if not yet. */
  crossesOneYearOn: Date | null;
  /** True when the gain uses the average cost because there is no live price. */
  gainIsEstimate: boolean;
}

export interface Trade {
  assetClass: string;
  side: "buy" | "sell";
  /** Null for a class with nothing held yet: the user picks a security. */
  symbol: string | null;
  name: string;
  /** Account(s) to trade in, comma separated; null when not known. */
  account: string | null;
  currency: CurrencySymbol | null;
  amountDisplay: number;
  /** Amount in the security's currency. */
  amountNative: number | null;
  shares: number | null;
  price: number | null;
  priceIsLive: boolean;
  tax?: SellTaxEstimate;
  /** Watchlist symbols in the class, for a class with nothing held. */
  suggestions?: string[];
}

export interface RebalancePlan {
  classes: ClassRow[];
  trades: Trade[];
  totals: {
    buys: number;
    sells: number;
    taxDisplay: number;
    taxRon: number;
    cashBefore: number;
    cashAfter: number;
  };
  warnings: string[];
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Tax withheld at source on selling `shares` of a position today, as the
 * Taxes page computes it for past sells: the rate for the holding period of
 * the oldest shares held, on the gain at average cost.
 */
export function estimateSellTax(
  p: Position,
  shares: number,
  today: Date,
  rates: ExchangeRates,
  toDisplay: ToDisplay
): SellTaxEstimate {
  const day = startOfDay(today);
  const year = day.getFullYear();
  const lookup = getTaxYear(year);
  const holdingPeriod = p.oldestOpen
    ? holdingPeriodBetween(p.oldestOpen, day)
    : null;
  const rate = holdingPeriod ? lookup.rates.gainsAtSource[holdingPeriod] : null;
  const gain = shares * (p.price - p.averageCost);
  const tax = rate !== null && gain > 0 ? gain * rate : 0;
  return {
    holdingPeriod,
    rate,
    gain,
    tax,
    taxRon: toRonAtYearlyRate(tax, p.currency, year, rates),
    taxDisplay: toDisplay(tax, p.currency),
    year,
    isFallback: lookup.isFallback,
    crossesOneYearOn:
      holdingPeriod === "underOneYear" && p.oldestOpen
        ? oneYearMark(p.oldestOpen)
        : null,
    gainIsEstimate: !p.priceIsLive,
  };
}

/** Known classes in display order, then any others alphabetically. */
function orderClasses(names: Iterable<string>): string[] {
  const known: readonly string[] = ASSET_CLASSES;
  return [...new Set(names)].sort((a, b) => {
    const ia = known.indexOf(a);
    const ib = known.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });
}

/** Display amount to shares and native amount of a symbol. */
function sizeTrade(
  g: { currency: CurrencySymbol; price: number },
  amountDisplay: number,
  toDisplay: ToDisplay
) {
  const unit = toDisplay(1, g.currency);
  const amountNative = unit > 0 ? amountDisplay / unit : null;
  const shares =
    amountNative !== null && g.price > 0 ? amountNative / g.price : null;
  return { amountNative, shares };
}

/**
 * Buys and sells that move the portfolio toward the target allocation.
 *
 * Classes are compared with their targets on the portfolio after the
 * contribution (securities + cash + new money). Money to invest is the
 * contribution, cash beyond its target band and, in "rebalance" mode, the
 * proceeds of trimming classes above their band. It goes first to classes
 * below their band, then to the remaining classes below target, largest
 * shortfall first (see waterFill). Within a class each holding aims for an
 * equal share: buys go to the most underweight holdings, sells come from the
 * most overweight ones, and from the account where the sell costs least tax.
 */
export function planRebalance(input: PlanInput): RebalancePlan {
  const { positions, cash, contribution, mode, driftThresholdPp } = input;
  const warnings: string[] = [];
  const groups = groupBySymbol(positions);

  const valueByClass = new Map<string, number>();
  for (const g of groups) {
    valueByClass.set(
      g.assetClass,
      (valueByClass.get(g.assetClass) ?? 0) + g.valueDisplay
    );
  }
  valueByClass.set(CASH_CLASS, cash);

  const targetSum = targetsSum(input.targets);
  const classes = orderClasses([
    ...Object.keys(input.targets),
    ...valueByClass.keys(),
  ]);
  if (targetSum <= 0) {
    warnings.push("No target allocation is set, so there is nothing to plan.");
  } else if (Math.abs(targetSum - 100) > 0.01) {
    warnings.push(
      `Targets add up to ${Math.round(targetSum * 100) / 100}%, not 100%; they are scaled to 100%.`
    );
  }
  for (const c of classes) {
    if (c === CASH_CLASS) continue;
    const held = (valueByClass.get(c) ?? 0) > EPS;
    const hasTarget = c in input.targets;
    if (held && !hasTarget) {
      warnings.push(`${c} has no target, so it is treated as 0%.`);
    }
  }

  const fraction = (c: string) =>
    targetSum > 0 ? (input.targets[c] ?? 0) / targetSum : 0;
  const value = (c: string) => valueByClass.get(c) ?? 0;
  const V = classes.reduce((s, c) => s + value(c), 0);
  const C = Math.max(0, contribution);
  const T = V + C;

  const drift = new Map<string, number>();
  for (const c of classes) {
    const pct = V > 0 ? (value(c) / V) * 100 : 0;
    drift.set(c, pct - fraction(c) * 100);
  }
  const overBand = (c: string) => drift.get(c)! > driftThresholdPp + EPS;
  const underBand = (c: string) => drift.get(c)! < -driftThresholdPp - EPS;

  // Sells (rebalance mode) and excess cash to deploy.
  const sell = new Map<string, number>();
  if (targetSum > 0) {
    for (const c of classes) {
      const excess = Math.max(0, value(c) - fraction(c) * T);
      if (c === CASH_CLASS) {
        if (overBand(c)) sell.set(c, excess);
      } else if (mode === "rebalance" && overBand(c) && excess > EPS) {
        sell.set(c, excess);
      }
    }
  }
  const sellOf = (c: string) => sell.get(c) ?? 0;
  const budget =
    targetSum > 0 ? C + classes.reduce((s, c) => s + sellOf(c), 0) : 0;

  // Gaps to the targets after the sells; positive gaps absorb the budget.
  const gap = (c: string) => fraction(c) * T - (value(c) - sellOf(c));
  const buy = new Map<string, number>();
  const tier1 = classes.filter((c) => underBand(c));
  const tier1Alloc = waterFill(tier1.map(gap), budget);
  tier1.forEach((c, i) => buy.set(c, tier1Alloc[i]!));
  let left = budget - tier1Alloc.reduce((s, a) => s + a, 0);
  if (left > EPS) {
    const gaps2 = classes.map((c) => gap(c) - (buy.get(c) ?? 0));
    const alloc2 = waterFill(gaps2, left);
    classes.forEach((c, i) => buy.set(c, (buy.get(c) ?? 0) + alloc2[i]!));
    left -= alloc2.reduce((s, a) => s + a, 0);
  }
  // Float residue (or no targets): keep as cash.
  if (left > EPS || targetSum <= 0) {
    buy.set(CASH_CLASS, (buy.get(CASH_CLASS) ?? 0) + Math.max(0, left));
  }
  const buyOf = (c: string) => buy.get(c) ?? 0;

  const cashAfter = value(CASH_CLASS) - sellOf(CASH_CLASS) + buyOf(CASH_CLASS);
  const watchlistByClass = new Map<string, string[]>();
  const held = new Set(groups.map((g) => g.symbol));
  for (const w of input.watchlist ?? []) {
    if (held.has(w.symbol)) continue;
    // Watchlist items have no name; a note such as "World ETF" still marks
    // an ETF.
    const c = getAssetClass({
      symbol: w.symbol,
      name: w.note,
      currency: w.currency,
      transactions: [],
    });
    watchlistByClass.set(c, [...(watchlistByClass.get(c) ?? []), w.symbol]);
  }

  const trades: Trade[] = [];
  const rows: ClassRow[] = classes.map((c) => {
    const isCash = c === CASH_CLASS;
    const inClass = groups.filter((g) => g.assetClass === c);
    const b = isCash ? 0 : buyOf(c);
    const s = isCash ? 0 : sellOf(c);
    const valueAfter = isCash ? cashAfter : value(c) - s + b;
    const noHoldings = !isCash && inClass.length === 0 && b > EPS;
    if (!isCash) {
      trades.push(
        ...classTrades(c, inClass, b, s, valueAfter, input, watchlistByClass)
      );
    }
    return {
      assetClass: c,
      targetPct: fraction(c) * 100,
      currentValue: value(c),
      currentPct: V > 0 ? (value(c) / V) * 100 : 0,
      driftPp: drift.get(c)!,
      outOfBand: overBand(c) || underBand(c),
      buy: isCash ? buyOf(c) : b,
      sell: isCash ? sellOf(c) : s,
      valueAfter,
      pctAfter: T > 0 ? (valueAfter / T) * 100 : 0,
      noHoldings,
    };
  });

  for (const c of Object.keys(input.targets)) {
    if (!KNOWN_CLASSES.has(c)) {
      warnings.push(
        `No holding is classed as "${c}"; known classes are ${ASSET_CLASSES.join(", ")}.`
      );
    }
  }

  const sellTrades = trades.filter((t) => t.side === "sell");
  return {
    classes: rows,
    trades,
    totals: {
      buys: trades
        .filter((t) => t.side === "buy")
        .reduce((s, t) => s + t.amountDisplay, 0),
      sells: sellTrades.reduce((s, t) => s + t.amountDisplay, 0),
      taxDisplay: sellTrades.reduce((s, t) => s + (t.tax?.taxDisplay ?? 0), 0),
      taxRon: sellTrades.reduce((s, t) => s + (t.tax?.taxRon ?? 0), 0),
      cashBefore: value(CASH_CLASS),
      cashAfter,
    },
    warnings,
  };
}

/** Splits a class's buy or sell amount over its holdings (equal weights). */
function classTrades(
  assetClass: string,
  inClass: readonly SymbolGroup[],
  buyAmount: number,
  sellAmount: number,
  classAfter: number,
  input: PlanInput,
  watchlistByClass: ReadonlyMap<string, string[]>
): Trade[] {
  const { toDisplay, today, rates } = input;
  if (buyAmount <= EPS && sellAmount <= EPS) return [];

  if (inClass.length === 0) {
    if (buyAmount <= EPS) return [];
    return [
      {
        assetClass,
        side: "buy",
        symbol: null,
        name: "No holding yet — pick one",
        account: null,
        currency: null,
        amountDisplay: buyAmount,
        amountNative: null,
        shares: null,
        price: null,
        priceIsLive: false,
        suggestions: watchlistByClass.get(assetClass) ?? [],
      },
    ];
  }

  const share = classAfter / inClass.length;
  const trades: Trade[] = [];

  if (buyAmount > EPS) {
    const alloc = waterFill(
      inClass.map((g) => share - g.valueDisplay),
      buyAmount
    );
    inClass.forEach((g, i) => {
      const amount = alloc[i]!;
      if (amount <= EPS) return;
      trades.push({
        assetClass,
        side: "buy",
        symbol: g.symbol,
        name: g.name,
        account: [...new Set(g.positions.map((p) => p.account))].join(", "),
        currency: g.currency,
        amountDisplay: amount,
        ...sizeTrade(g, amount, toDisplay),
        price: g.price,
        priceIsLive: g.priceIsLive,
      });
    });
  }

  if (sellAmount > EPS) {
    const alloc = waterFill(
      inClass.map((g) => g.valueDisplay - share),
      sellAmount
    );
    inClass.forEach((g, i) => {
      let amount = alloc[i]!;
      if (amount <= EPS) return;
      // Sell first where it costs least tax: shares held over a year, then
      // the smallest gain.
      const order = [...g.positions].sort((a, b) => {
        const pa = estimateSellTax(a, a.shares, today, rates, toDisplay);
        const pb = estimateSellTax(b, b.shares, today, rates, toDisplay);
        const rank = (t: SellTaxEstimate) =>
          t.holdingPeriod === "overOneYear" ? 0 : 1;
        if (rank(pa) !== rank(pb)) return rank(pa) - rank(pb);
        const gainPct = (p: Position) =>
          p.cost > 0 ? p.unrealized / p.cost : 0;
        return gainPct(a) - gainPct(b);
      });
      for (const p of order) {
        if (amount <= EPS) break;
        const take = Math.min(amount, p.valueDisplay);
        amount -= take;
        const sized = sizeTrade(p, take, toDisplay);
        const shares = Math.min(sized.shares ?? 0, p.shares);
        trades.push({
          assetClass,
          side: "sell",
          symbol: p.symbol,
          name: p.name,
          account: p.account,
          currency: p.currency,
          amountDisplay: take,
          amountNative: sized.amountNative,
          shares: sized.shares === null ? null : shares,
          price: p.price,
          priceIsLive: p.priceIsLive,
          tax: estimateSellTax(p, shares, today, rates, toDisplay),
        });
      }
    });
  }

  return trades;
}
