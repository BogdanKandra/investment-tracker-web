import type { SecurityTransaction, Transaction } from "../types";
import { parseDate } from "../utils/dates";

/**
 * Sector and industry of a security, as stored on each Buy (`sector`,
 * `industry`). Stocks use Yahoo Finance's labels (e.g. "Technology" /
 * "Consumer Electronics"); ETFs and crypto have fixed labels, since they
 * span many businesses or none.
 */
export interface Classification {
  sector: string;
  industry: string;
}

/** Sector and industry of an ETF unless set otherwise (e.g. a sector ETF). */
export const ETF_LABEL = "Diversified (ETF)";
export const CRYPTO_LABEL = "Cryptocurrency";
/** Shown for a holding without a classified Buy; the file always has one. */
export const UNCLASSIFIED = "Unclassified";

/** Crypto pairs as Yahoo lists them, e.g. BTC-EUR. */
const CRYPTO_SYMBOL = /^[A-Z]+-[A-Z]{3}$/;

export function isCryptoSymbol(symbol: string): boolean {
  return CRYPTO_SYMBOL.test(symbol);
}

/** "ETF" as a word, so Netflix isn't one. */
const ETF_WORD = /\bETFS?\b/;

/**
 * An ETF by its name ("SPDR S&P 500 ETF") or a ticker ending in ETF
 * (TVBETETF.RO).
 */
export function isEtf(symbol: string, name: string): boolean {
  const ticker = symbol.toUpperCase().split(".")[0] ?? "";
  return ETF_WORD.test(name.toUpperCase()) || /ETFS?$/.test(ticker);
}

/**
 * The security a derived symbol belongs to, e.g. ETL.PA for subscription
 * rights listed as ETL.PA-DPS; null when there is none.
 */
export function baseSymbol(symbol: string): string | null {
  const m = /^(.+\.[A-Z]{1,3})-[A-Z0-9]+$/.exec(symbol);
  return m ? m[1]! : null;
}

/** The fixed classification of crypto and ETFs; null for anything else. */
export function defaultClassification(
  symbol: string,
  name: string
): Classification | null {
  if (isCryptoSymbol(symbol)) {
    return { sector: CRYPTO_LABEL, industry: CRYPTO_LABEL };
  }
  if (isEtf(symbol, name)) return { sector: ETF_LABEL, industry: ETF_LABEL };
  return null;
}

/** Search endpoint (v1/finance/search) path and query, for one symbol. */
export function yahooSearchPath(symbol: string): string {
  return `/v1/finance/search?q=${encodeURIComponent(symbol)}&quotesCount=5&newsCount=0`;
}

interface SearchQuote {
  symbol?: unknown;
  quoteType?: unknown;
  sector?: unknown;
  industry?: unknown;
  longname?: unknown;
  shortname?: unknown;
}

export interface SearchMatch extends Classification {
  /** The company's name as Yahoo lists it, when given. */
  name?: string;
}

const text = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

/**
 * Reads the classification of `symbol` from a Yahoo search response: the
 * quote with exactly that symbol, as an ETF or crypto (fixed labels) or a
 * stock with both a sector and an industry. Null when there is no such
 * quote.
 */
export function classifyFromSearch(
  json: unknown,
  symbol: string
): SearchMatch | null {
  const quotes = (json as { quotes?: unknown } | null)?.quotes;
  if (!Array.isArray(quotes)) return null;
  const wanted = symbol.trim().toUpperCase();
  const quote = (quotes as SearchQuote[]).find(
    (q) => typeof q?.symbol === "string" && q.symbol.toUpperCase() === wanted
  );
  if (!quote) return null;

  const name = text(quote.longname) ?? text(quote.shortname);
  const withName = (c: Classification): SearchMatch =>
    name ? { ...c, name } : c;
  switch (quote.quoteType) {
    case "ETF":
    case "MUTUALFUND":
      return withName({ sector: ETF_LABEL, industry: ETF_LABEL });
    case "CRYPTOCURRENCY":
      return withName({ sector: CRYPTO_LABEL, industry: CRYPTO_LABEL });
  }
  const sector = text(quote.sector);
  const industry = text(quote.industry);
  return sector && industry ? withName({ sector, industry }) : null;
}

/**
 * The classification of each symbol bought in the accounts, from its
 * latest Buy, so its Sells and Dividends can be grouped with it.
 */
export function classificationsBySymbol(
  accounts: ReadonlyArray<{ transactions: readonly Transaction[] }>
): Map<string, Classification> {
  const latest = new Map<string, { time: number; c: Classification }>();
  for (const a of accounts) {
    for (const t of a.transactions) {
      if (t.type !== "Buy" || !t.sector || !t.industry) continue;
      const time = parseDate(t.date).getTime();
      const prev = latest.get(t.symbol);
      if (!prev || time >= prev.time) {
        latest.set(t.symbol, {
          time,
          c: { sector: t.sector, industry: t.industry },
        });
      }
    }
  }
  return new Map([...latest].map(([s, { c }]) => [s, c]));
}

/** Distinct values, sorted alphabetically. */
export function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

/**
 * The classification of a holding: that of its latest Buy (all Buys of a
 * symbol normally agree, see portfolioEdits.ts). Holdings merged across
 * accounts carry every account's transactions, so this works for them too.
 */
export function classificationOf(holding: {
  transactions: readonly SecurityTransaction[];
}): Classification {
  let latest: { time: number; c: Classification } | null = null;
  for (const t of holding.transactions) {
    if (t.type !== "Buy" || !t.sector || !t.industry) continue;
    const time = parseDate(t.date).getTime();
    if (!latest || time >= latest.time) {
      latest = { time, c: { sector: t.sector, industry: t.industry } };
    }
  }
  return latest?.c ?? { sector: UNCLASSIFIED, industry: UNCLASSIFIED };
}
