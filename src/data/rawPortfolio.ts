import type {
  CurrencySymbol,
  InvestmentPlan,
  TransactionType,
} from "../types";

/**
 * The shape of data/portfolio.json as stored on disk, before the loader maps
 * each `fee` to commission / taxWithheld (see validatePortfolio.ts). The
 * editing page works on this form so a save writes back exactly the file
 * format. Unknown extra keys are kept as they are.
 */

export interface RawTransaction {
  date: string; // DD-MM-YYYY
  type: TransactionType;
  currency: CurrencySymbol;
  fee: number;
  note: string;
  country?: string;
  // Buy, Sell, Dividend
  symbol?: string;
  name?: string;
  shares?: number;
  price?: number;
  isin?: string;
  // Buy (required there)
  sector?: string;
  industry?: string;
  // Interest
  amount?: number;
  [key: string]: unknown;
}

export interface RawAccount {
  account_name: string;
  cash: number;
  currency: CurrencySymbol;
  w_8ben_activated_at?: string;
  w_8ben_renewed_at?: string[];
  dividend_fee?: "tax" | "commission";
  transactions: RawTransaction[];
  [key: string]: unknown;
}

export interface RawPortfolio {
  updated_at: string;
  w_8ben_activated_at?: string;
  w_8ben_renewed_at?: string[];
  target_asset_class_distribution: Record<string, number>;
  investment_plan?: InvestmentPlan;
  accounts: RawAccount[];
  watchlist: Array<{ symbol: string; currency: CurrencySymbol; note: string }>;
  [key: string]: unknown;
}
