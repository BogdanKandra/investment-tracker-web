export type SecurityTransactionType = "Buy" | "Sell" | "Dividend";
export type TransactionType = SecurityTransactionType | "Interest";
/** Every supported currency. Adding one here (plus its ISO code in
 *  utils/currency.ts and a fallback rate) is all a new currency needs. */
export const CURRENCY_SYMBOLS = ["$", "€", "RON", "DKK"] as const;
export type CurrencySymbol = (typeof CURRENCY_SYMBOLS)[number];

/*
 * In data/portfolio.json every transaction has a single `fee` field. Its
 * meaning depends on the type, so the loader (data/validatePortfolio.ts)
 * maps it to a named field:
 *   Buy                     -> commission  (broker fee, money paid out)
 *   Sell, Dividend, Interest -> taxWithheld (income tax kept at source)
 * except that dividends in accounts with `dividend_fee: "commission"` map it
 * to the dividend's commission (e.g. TradeVille, where Romanian dividends
 * arrive already net of tax and the fee is the broker's charge).
 */

interface TransactionBase {
  date: string; // DD-MM-YYYY
  currency: CurrencySymbol;
  note: string;
  country?: string; // Country of incorporation/domicile
}

interface SecurityFields {
  symbol: string;
  name: string;
  shares: number;
  price: number;
  isin?: string; // ISO 6166, e.g. "US0378331005"
}

export interface BuyTransaction extends TransactionBase, SecurityFields {
  type: "Buy";
  /** Broker commission paid on top of shares * price. */
  commission: number;
  /** The company's sector, e.g. "Technology" (see data/industry.ts). */
  sector: string;
  /** The company's industry, e.g. "Consumer Electronics". */
  industry: string;
}

export interface SellTransaction extends TransactionBase, SecurityFields {
  type: "Sell";
  /** Income tax on the gain, withheld by the broker. */
  taxWithheld: number;
}

/** `shares` is the number of shares held, `price` the dividend per share. */
export interface DividendTransaction extends TransactionBase, SecurityFields {
  type: "Dividend";
  /** Dividend tax withheld at source. */
  taxWithheld: number;
  /** Broker charge on the payment (accounts with dividend_fee: "commission"). */
  commission: number;
}

/** A transaction on a security. */
export type SecurityTransaction =
  BuyTransaction | SellTransaction | DividendTransaction;

/** Interest paid on cash held at the broker. */
export interface InterestTransaction extends TransactionBase {
  type: "Interest";
  amount: number;
  /** Income tax withheld at source. */
  taxWithheld: number;
}

/** Narrow on `type` to get the matching fields. */
export type Transaction = SecurityTransaction | InterestTransaction;

/** Commission paid and tax withheld on a transaction, for generic displays. */
export function transactionCharges(tx: Transaction): {
  commission: number;
  taxWithheld: number;
} {
  switch (tx.type) {
    case "Buy":
      return { commission: tx.commission, taxWithheld: 0 };
    case "Dividend":
      return { commission: tx.commission, taxWithheld: tx.taxWithheld };
    default:
      return { commission: 0, taxWithheld: tx.taxWithheld };
  }
}

/** What a dividend actually paid out: gross minus tax and broker charge. */
export function dividendNet(tx: DividendTransaction): number {
  return tx.shares * tx.price - tx.taxWithheld - tx.commission;
}

export function isSecurityTransaction(
  tx: Transaction
): tx is SecurityTransaction {
  return tx.type !== "Interest";
}

export interface Account {
  account_name: string;
  cash: number;
  currency: CurrencySymbol;
  /** W-8BEN date (DD-MM-YYYY) for this broker; overrides the portfolio-wide one. */
  w_8ben_activated_at?: string;
  /** Dates (DD-MM-YYYY) of later W-8BEN forms that renewed this one. */
  w_8ben_renewed_at?: string[];
  /** Meaning of a dividend's `fee` in the file: tax withheld (default) or a broker charge. */
  dividend_fee?: "tax" | "commission";
  transactions: Transaction[];
}

export interface WatchlistItem {
  symbol: string;
  currency: CurrencySymbol;
  note: string;
}

export interface PortfolioData {
  updated_at: string;
  /** Date (DD-MM-YYYY) when the W-8BEN tax treaty was activated, reducing
   *  US dividend withholding from 30% to 10%. Default for accounts that
   *  don't set their own. */
  w_8ben_activated_at?: string;
  /** Dates (DD-MM-YYYY) of later W-8BEN forms that renewed the default one. */
  w_8ben_renewed_at?: string[];
  target_asset_class_distribution: Record<string, number>;
  /** Settings of the Insights page's investment plan. */
  investment_plan?: InvestmentPlan;
  accounts: Account[];
  watchlist: WatchlistItem[];
}

/**
 * How the investment plan works toward the targets: invest new money only,
 * also sell what is overweight, or rank holdings by distance from their
 * 52-week peak.
 */
export const REBALANCE_MODES = ["contribute", "rebalance", "peak"] as const;
export type RebalanceMode = (typeof REBALANCE_MODES)[number];

/** Investment plan settings; every field is optional (see investmentPlan.ts). */
export interface InvestmentPlan {
  /** New money to invest each time (e.g. monthly). */
  monthly_contribution?: number;
  contribution_currency?: CurrencySymbol;
  /** Classes further than this from their target (percentage points) are acted on first. */
  drift_threshold_pp?: number;
  /** Warn when one position (ETFs excepted) is more than this % of the securities. */
  position_limit_pct?: number;
  /** Warn when one currency is more than this % of the portfolio. */
  currency_limit_pct?: number;
  default_mode?: RebalanceMode;
}

export interface Holding {
  symbol: string;
  name: string;
  currency: CurrencySymbol;
  accountName: string;
  totalShares: number;
  /** Average purchase cost of the shares held (average-cost method). */
  averageCost: number;
  /** Purchase cost of the shares held. */
  totalInvested: number;
  /** Commissions paid on buys. */
  totalCommission: number;
  /** Income tax withheld on sells. */
  totalTaxWithheld: number;
  transactions: SecurityTransaction[];
  isClosed: boolean;
  realizedPnL: number;
}

/**
 * How many units of each currency one US dollar buys ("$" is always 1).
 * Any pair converts through USD, so a new currency needs one entry here.
 */
export type ExchangeRates = Record<CurrencySymbol, number>;

/** Where the current exchange rates came from. */
export interface RatesStatus {
  source: "loading" | "live" | "fallback";
  /** Date the rates apply to (YYYY-MM-DD), when known. */
  asOf: string | null;
}

export type TimeRange =
  | "1D"
  | "1W"
  | "2W"
  | "1M"
  | "2M"
  | "3M"
  | "6M"
  | "1Y"
  | "2Y"
  | "3Y"
  | "5Y"
  | "ALL";

export interface OhlcData {
  time: string | number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface MarkerData {
  time: string;
  position: "aboveBar" | "belowBar";
  color: string;
  shape: "arrowDown" | "arrowUp";
  text: string;
}
