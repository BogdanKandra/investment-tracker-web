import type { CurrencySymbol, Transaction } from "../types";
import { isCryptoSymbol, isEtf } from "./industry";
import { getCountryFromSymbol } from "./taxCalculator";

export { isCryptoSymbol };

/**
 * Asset classes the app knows, in display order. Targets in
 * `target_asset_class_distribution` should use these names; "Cash" is the
 * accounts' cash balances.
 */
export const ASSET_CLASSES = [
  "US Stocks",
  "International Stocks",
  "ETF",
  "Crypto",
  "Cash",
] as const;

export const CASH_CLASS = "Cash";

/**
 * The asset class of a security: crypto by its symbol pattern, ETF when the
 * name or symbol says so, otherwise a stock classed by its country (see
 * getCountryFromSymbol: explicit country, ISIN, exchange suffix, then the
 * currency). Only USA counts as "US Stocks".
 */
export function getAssetClass(holding: {
  symbol: string;
  name: string;
  currency: CurrencySymbol;
  transactions: readonly Transaction[];
}): string {
  const { symbol, name, currency, transactions } = holding;

  if (isCryptoSymbol(symbol)) return "Crypto";

  if (isEtf(symbol, name)) return "ETF";

  let country: string | undefined;
  let isin: string | undefined;
  for (const t of transactions) {
    if (t.type === "Interest") continue;
    country ??= t.country;
    isin ??= t.isin;
  }
  return getCountryFromSymbol(symbol, currency, isin, country) === "USA"
    ? "US Stocks"
    : "International Stocks";
}
