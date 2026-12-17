import type { Account, CurrencySymbol, Holding } from "../../types";
import { getCurrentHoldings } from "../holdingAggregator";
import { matchAverageCost, type OpenPurchase } from "../costBasis";
import { getAssetClass } from "../assetClass";
import { getCountryFromSymbol } from "../taxCalculator";
import { classificationOf } from "../industry";

/** Converts an amount in `currency` to the display currency. */
export type ToDisplay = (amount: number, currency: CurrencySymbol) => number;

/** A current holding in one account, valued at the latest price. */
export interface Position {
  account: string;
  symbol: string;
  name: string;
  currency: CurrencySymbol;
  assetClass: string;
  country: string;
  sector: string;
  industry: string;
  shares: number;
  averageCost: number;
  /** Purchase cost of the shares held, in the holding's currency. */
  cost: number;
  /** Live price, or the average cost when there is none. */
  price: number;
  priceIsLive: boolean;
  value: number;
  valueDisplay: number;
  costDisplay: number;
  unrealized: number;
  unrealizedDisplay: number;
  /** Date of the oldest shares still held (decides the holding period). */
  oldestOpen: Date | null;
  openLots: OpenPurchase[];
  holding: Holding;
}

function firstSecurityField(
  h: Holding,
  key: "country" | "isin"
): string | undefined {
  for (const t of h.transactions) {
    const v = t[key];
    if (v) return v;
  }
  return undefined;
}

/** One position per account and symbol held, valued at live prices. */
export function buildPositions(
  accounts: readonly Account[],
  prices: ReadonlyMap<string, number>,
  toDisplay: ToDisplay
): Position[] {
  const positions: Position[] = [];
  for (const acct of accounts) {
    for (const h of getCurrentHoldings([acct])) {
      const live = prices.get(h.symbol);
      const price = live ?? h.averageCost;
      const value = h.totalShares * price;
      const unrealized = value - h.totalInvested;
      const { openPurchases } = matchAverageCost(h.transactions);
      const { sector, industry } = classificationOf(h);
      positions.push({
        account: acct.account_name,
        symbol: h.symbol,
        name: h.name,
        currency: h.currency,
        assetClass: getAssetClass(h),
        country: getCountryFromSymbol(
          h.symbol,
          h.currency,
          firstSecurityField(h, "isin"),
          firstSecurityField(h, "country")
        ),
        sector,
        industry,
        shares: h.totalShares,
        averageCost: h.averageCost,
        cost: h.totalInvested,
        price,
        priceIsLive: live !== undefined,
        value,
        valueDisplay: toDisplay(value, h.currency),
        costDisplay: toDisplay(h.totalInvested, h.currency),
        unrealized,
        unrealizedDisplay: toDisplay(unrealized, h.currency),
        oldestOpen: openPurchases[0]?.date ?? null,
        openLots: openPurchases,
        holding: h,
      });
    }
  }
  return positions;
}

/** A symbol's positions across accounts. */
export interface SymbolGroup {
  symbol: string;
  name: string;
  currency: CurrencySymbol;
  assetClass: string;
  country: string;
  sector: string;
  industry: string;
  shares: number;
  price: number;
  priceIsLive: boolean;
  valueDisplay: number;
  costDisplay: number;
  positions: Position[];
}

export function groupBySymbol(positions: readonly Position[]): SymbolGroup[] {
  const groups = new Map<string, SymbolGroup>();
  for (const p of positions) {
    const g = groups.get(p.symbol);
    if (!g) {
      groups.set(p.symbol, {
        symbol: p.symbol,
        name: p.name,
        currency: p.currency,
        assetClass: p.assetClass,
        country: p.country,
        sector: p.sector,
        industry: p.industry,
        shares: p.shares,
        price: p.price,
        priceIsLive: p.priceIsLive,
        valueDisplay: p.valueDisplay,
        costDisplay: p.costDisplay,
        positions: [p],
      });
    } else {
      g.shares += p.shares;
      g.valueDisplay += p.valueDisplay;
      g.costDisplay += p.costDisplay;
      g.positions.push(p);
    }
  }
  return [...groups.values()];
}

export interface CashRow {
  account: string;
  currency: CurrencySymbol;
  cash: number;
  cashDisplay: number;
}

export function cashRows(
  accounts: readonly Account[],
  toDisplay: ToDisplay
): CashRow[] {
  return accounts.map((a) => ({
    account: a.account_name,
    currency: a.currency,
    cash: a.cash,
    cashDisplay: toDisplay(a.cash, a.currency),
  }));
}
