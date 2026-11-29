import computed from "./bnrYearlyAverages.json";
import type { CurrencySymbol } from "../types";
import { currencyLabel } from "../utils/currency";

/**
 * BNR yearly average exchange rates (RON per unit), used for every tax
 * figure. Two sources:
 *  - bnrYearlyAverages.json: averages of BNR's daily rates, written by
 *    `npm run update-bnr-rates`. The current year is year-to-date.
 *  - OFFICIAL_YEARLY_AVERAGES below: BNR's published annual figures, entered
 *    by hand. They take precedence.
 */

interface ComputedYear {
  days: number;
  lastDate: string;
  complete: boolean;
  source: string;
  rates: Record<string, number>;
}

const COMPUTED = computed as Record<string, ComputedYear>;

export const OFFICIAL_YEARLY_AVERAGES: Readonly<
  Record<number, Readonly<Record<string, number>>>
> = {
  2024: { USD: 4.5984, EUR: 4.9746, DKK: 0.6669 },
  // Check against BNR's published 2025 average: the average of BNR's daily
  // 2025 rates is USD 4.4645, EUR 5.0431, DKK 0.6757.
  2025: { USD: 4.4705, EUR: 5.0415, DKK: 0.6755 },
};

export type YearlyRateQuality = "official" | "complete" | "year-to-date";

export interface YearlyRate {
  /** RON per unit of the currency. */
  rate: number;
  quality: YearlyRateQuality;
  /** For year-to-date averages: last day included (YYYY-MM-DD). */
  through?: string;
}

/** The yearly average RON rate for a currency, or undefined if not recorded. */
export function getYearlyAverageRate(
  currency: CurrencySymbol,
  year: number
): YearlyRate | undefined {
  if (currency === "RON") return { rate: 1, quality: "official" };
  const code = currencyLabel(currency);
  const official = OFFICIAL_YEARLY_AVERAGES[year]?.[code];
  if (official) return { rate: official, quality: "official" };
  const entry = COMPUTED[String(year)];
  const rate = entry?.rates[code];
  if (!entry || !rate) return undefined;
  return entry.complete
    ? { rate, quality: "complete" }
    : { rate, quality: "year-to-date", through: entry.lastDate };
}

export interface YearlyRateIssues {
  /** Currencies with no yearly average: converted at today's rate. */
  missing: CurrencySymbol[];
  /** Currencies whose average covers only part of the year. */
  yearToDate: CurrencySymbol[];
  /** Last day of the year-to-date averages, if any. */
  through: string | null;
}

/** Which of the given currencies lack a full-year average for `year`. */
export function yearlyRateIssues(
  year: number,
  currencies: Iterable<CurrencySymbol>
): YearlyRateIssues {
  const issues: YearlyRateIssues = { missing: [], yearToDate: [], through: null };
  for (const c of new Set(currencies)) {
    if (c === "RON") continue;
    const r = getYearlyAverageRate(c, year);
    if (!r) issues.missing.push(c);
    else if (r.quality === "year-to-date") {
      issues.yearToDate.push(c);
      issues.through = r.through ?? null;
    }
  }
  return issues;
}
