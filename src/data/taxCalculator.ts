import {
  dividendNet,
  type Account,
  type CurrencySymbol,
  type DividendTransaction,
  type ExchangeRates,
  type PortfolioData,
  type SecurityTransaction,
} from "../types";
import { formatDateStr, parseDate } from "../utils/dates";
import { matchAverageCost, type HoldingPeriod } from "./costBasis";
import { getTaxYear } from "./taxYears";
import { convertCurrency } from "../utils/currency";
import { getYearlyAverageRate } from "./bnrRates";

/**
 * History of the Romanian minimum gross wage (salariul de bază minim brut pe
 * țară), in RON. Each entry applies from `effectiveFrom` until the next entry.
 * Keep entries sorted ascending by date. Mid-year raises go here too.
 */
export const ROMANIAN_MINIMUM_WAGE_HISTORY: ReadonlyArray<{
  effectiveFrom: string; // ISO date, YYYY-MM-DD
  amount: number;
}> = [
  { effectiveFrom: "2023-10-01", amount: 3300 }, // HG 900/2023
  { effectiveFrom: "2024-07-01", amount: 3700 }, // HG 598/2024
  { effectiveFrom: "2025-01-01", amount: 4050 }, // HG 1506/2024
  { effectiveFrom: "2026-07-01", amount: 4325 }, // HG 146/2026
];

/**
 * Minimum gross wage in force on the given ISO date (YYYY-MM-DD), or
 * undefined if the date is before the first recorded entry.
 */
export function getMinimumWageAt(isoDate: string): number | undefined {
  let wage: number | undefined;
  for (const entry of ROMANIAN_MINIMUM_WAGE_HISTORY) {
    if (entry.effectiveFrom > isoDate) break;
    wage = entry.amount;
  }
  return wage;
}

/**
 * Minimum wage used for the CASS brackets on income earned in `incomeYear`.
 * Per Codul fiscal art. 135^1 alin. (3), the brackets use the minimum wage in
 * force on 1 January of the year the income was earned. Raises later in that
 * year (e.g. 1 July 2026) do not change that year's brackets.
 */
export function getCassMinimumWage(incomeYear: number): number | undefined {
  return getMinimumWageAt(`${incomeYear}-01-01`);
}

/**
 * First income year whose CASS wage is known, i.e. the first year whose
 * 1 January is covered by the history (the year after the first entry, unless
 * that entry starts exactly on 1 January).
 */
export const FIRST_CASS_INCOME_YEAR = (() => {
  const first = ROMANIAN_MINIMUM_WAGE_HISTORY[0]!.effectiveFrom;
  const year = Number(first.slice(0, 4));
  return first.endsWith("-01-01") ? year : year + 1;
})();

const ISO_ALPHA2_TO_COUNTRY: Record<string, string> = {
  US: "USA",
  GB: "United Kingdom",
  IE: "Ireland",
  FR: "France",
  DE: "Germany",
  NL: "Netherlands",
  BE: "Belgium",
  LU: "Luxembourg",
  CH: "Switzerland",
  SE: "Sweden",
  DK: "Denmark",
  NO: "Norway",
  FI: "Finland",
  IT: "Italy",
  ES: "Spain",
  PT: "Portugal",
  AT: "Austria",
  CA: "Canada",
  AU: "Australia",
  JP: "Japan",
  CN: "China",
  HK: "Hong Kong",
  KR: "South Korea",
  TW: "Taiwan",
  SG: "Singapore",
  BR: "Brazil",
  IN: "India",
  RO: "Romania",
  GR: "Greece",
  PL: "Poland",
  CZ: "Czech Republic",
  IL: "Israel",
  ZA: "South Africa",
  MX: "Mexico",
};

/**
 * Derive the country of origin for a security.
 * Priority:
 *  1. Explicit `country` field (populated by scripts/populate-countries.ts)
 *  2. ISIN prefix (first 2 chars = ISO 3166-1 alpha-2 country code)
 *  3. Symbol exchange suffix (.RO, .PA, .DE, .AS)
 *  4. Currency-based fallback ($ → USA)
 */
export function getCountryFromSymbol(
  symbol: string,
  currency: CurrencySymbol,
  isin?: string,
  country?: string
): string {
  if (country) return country;

  if (isin && isin.length >= 2) {
    const code = isin.substring(0, 2).toUpperCase();
    const resolved = ISO_ALPHA2_TO_COUNTRY[code];
    if (resolved) return resolved;
  }

  if (symbol.endsWith(".RO")) return "Romania";
  if (symbol.endsWith(".PA")) return "France";
  if (symbol.endsWith(".DE")) return "Germany";
  if (symbol.endsWith(".AS")) return "Netherlands";
  if (currency === "$") return "USA";
  return "Other";
}

/**
 * Converts an amount to RON for tax purposes in `year`, at the BNR yearly
 * average (see bnrRates.ts). Years without an average fall back to the
 * given live rates; yearlyRateIssues() tells the UI when that happens.
 */
export function toRonAtYearlyRate(
  amount: number,
  currency: CurrencySymbol,
  year: number,
  rates: ExchangeRates
): number {
  if (currency === "RON") return amount;
  const yearly = getYearlyAverageRate(currency, year);
  if (yearly) return amount * yearly.rate;
  return convertCurrency(amount, currency, "RON", rates);
}

export interface TaxCreditInput {
  country: string;
  grossRon: number;
  /** Tax already withheld on this income (abroad, or at source). */
  withheldRon: number;
}

export interface TaxCreditLine {
  country: string;
  grossRon: number;
  withheldRon: number;
  /** Rate × gross: the Romanian tax before credit. */
  romanianTaxRon: number;
  /** Withheld tax credited, at most the Romanian tax. */
  creditRon: number;
  /** What is left to pay: Romanian tax − credit, never negative. */
  dueRon: number;
}

export interface TaxCreditResult {
  lines: TaxCreditLine[];
  romanianTaxRon: number;
  creditRon: number;
  dueRon: number;
}

/**
 * Romanian tax due on income already taxed elsewhere, per country per year:
 * tax withheld is credited up to the Romanian tax on that country's income,
 * so over-withholding on one payment offsets another from the same country,
 * but never another country's, and never produces a refund. Lines are
 * sorted by gross, largest first.
 */
export function computeTaxCredit(
  rows: Iterable<TaxCreditInput>,
  rate: number,
  options: {
    /**
     * Countries whose credit is worked out payment by payment, so one
     * payment's excess withholding can't cover another's missing tax. Use
     * it for Romanian-source income, where each payer's withholding is
     * final for that payment.
     */
    perPayment?: (country: string) => boolean;
  } = {}
): TaxCreditResult {
  const byCountry = new Map<
    string,
    { grossRon: number; withheldRon: number; creditRon: number }
  >();
  for (const r of rows) {
    const e = byCountry.get(r.country) ?? {
      grossRon: 0,
      withheldRon: 0,
      creditRon: 0,
    };
    e.grossRon += r.grossRon;
    e.withheldRon += r.withheldRon;
    e.creditRon += Math.min(r.withheldRon, rate * r.grossRon);
    byCountry.set(r.country, e);
  }

  const lines: TaxCreditLine[] = [];
  for (const [country, e] of byCountry) {
    const romanianTaxRon = rate * e.grossRon;
    const creditRon = options.perPayment?.(country)
      ? e.creditRon
      : Math.min(e.withheldRon, romanianTaxRon);
    lines.push({
      country,
      grossRon: e.grossRon,
      withheldRon: e.withheldRon,
      romanianTaxRon,
      creditRon,
      dueRon: romanianTaxRon - creditRon,
    });
  }
  lines.sort((a, b) => b.grossRon - a.grossRon);

  const total = (k: "romanianTaxRon" | "creditRon" | "dueRon") =>
    lines.reduce((s, l) => s + l[k], 0);
  return {
    lines,
    romanianTaxRon: total("romanianTaxRon"),
    creditRon: total("creditRon"),
    dueRon: total("dueRon"),
  };
}

/** W-8BEN: US dividend withholding without and with the tax treaty. */
export const W8BEN_PRE_TREATY_RATE = 0.3;
export const W8BEN_POST_TREATY_RATE = 0.1;

/**
 * A W-8BEN stays in effect until the last day of the third calendar year
 * after the year it was signed: one signed in 2026 lasts until 31 Dec 2029.
 * The app only has the dates entered for the forms, so it takes those as
 * the signing dates.
 */
export function w8benValidUntil(signed: Date): Date {
  return new Date(signed.getFullYear() + 3, 11, 31);
}

/** One W-8BEN form: in effect from `signed` to `validUntil`, inclusive. */
export interface W8benPeriod {
  signed: Date;
  validUntil: Date;
}

/** The fields of an account (or the portfolio) that record W-8BEN forms. */
interface W8benFields {
  w_8ben_activated_at?: string;
  w_8ben_renewed_at?: string[];
}

/** The forms recorded on an account or the portfolio, oldest first. */
function periodsOf(source: W8benFields): W8benPeriod[] {
  if (!source.w_8ben_activated_at) return [];
  return [source.w_8ben_activated_at, ...(source.w_8ben_renewed_at ?? [])]
    .map(parseDate)
    .sort((a, b) => a.getTime() - b.getTime())
    .map((signed) => ({ signed, validUntil: w8benValidUntil(signed) }));
}

/**
 * W-8BEN is filed per broker: an account that has its own first form uses
 * its own forms (first one and renewals), otherwise the portfolio-wide ones
 * apply. Empty if neither has any.
 */
export function w8benPeriodsFor(
  account: Account,
  portfolio: PortfolioData
): W8benPeriod[] {
  return periodsOf(account.w_8ben_activated_at ? account : portfolio);
}

/** True when any account (or the portfolio default) has a W-8BEN date. */
export function hasW8ben(portfolio: PortfolioData): boolean {
  return (
    !!portfolio.w_8ben_activated_at ||
    portfolio.accounts.some((a) => !!a.w_8ben_activated_at)
  );
}

/**
 * Whether a dividend got the treaty rate: paid by a US company (by country,
 * whatever the payment currency) while one of the account's W-8BEN forms
 * was in effect. Between a form's expiry and its renewal, US dividends are
 * pre-treaty again.
 */
export function isPostTreaty(
  tx: DividendTransaction,
  periods: readonly W8benPeriod[]
): boolean {
  const country = getCountryFromSymbol(
    tx.symbol,
    tx.currency,
    tx.isin,
    tx.country
  );
  if (country !== "USA") return false;
  const paid = parseDate(tx.date);
  return periods.some((p) => paid >= p.signed && paid <= p.validUntil);
}

/** "since 01 Jan 2025", or per-account dates when accounts set their own. */
export function describeW8benDates(portfolio: PortfolioData): string {
  const own = portfolio.accounts.filter((a) => a.w_8ben_activated_at);
  const parts = own.map(
    (a) => `${formatDateStr(a.w_8ben_activated_at!)} (${a.account_name})`
  );
  if (portfolio.w_8ben_activated_at) {
    const date = formatDateStr(portfolio.w_8ben_activated_at);
    parts.push(own.length ? `${date} (other accounts)` : date);
  }
  return `since ${parts.join(", ")}`;
}

export interface W8benValidity {
  /** The account it applies to, or "other accounts" for the default forms. */
  label: string;
  /** Last day of the latest form. */
  validUntil: Date;
  /** True once the latest form's last day has passed. */
  expired: boolean;
  /** Past stretches with no form in effect (between expiry and renewal). */
  gaps: Array<{ from: Date; to: Date }>;
}

/** True when W-8BEN forms are on file but none is in effect any more. */
export function w8benAllExpired(
  portfolio: PortfolioData,
  today: Date = new Date()
): boolean {
  const forms = w8benValidity(portfolio, today);
  return forms.length > 0 && forms.every((f) => f.expired);
}

/** How long each W-8BEN on file stays in effect, in display order. */
export function w8benValidity(
  portfolio: PortfolioData,
  today: Date = new Date()
): W8benValidity[] {
  const entry = (label: string, source: W8benFields): W8benValidity => {
    const periods = periodsOf(source);
    const gaps: W8benValidity["gaps"] = [];
    let coveredUntil = periods[0]!.validUntil;
    for (const p of periods.slice(1)) {
      const dayAfter = new Date(
        coveredUntil.getFullYear(),
        coveredUntil.getMonth(),
        coveredUntil.getDate() + 1
      );
      if (p.signed > dayAfter) {
        const dayBefore = new Date(
          p.signed.getFullYear(),
          p.signed.getMonth(),
          p.signed.getDate() - 1
        );
        gaps.push({ from: dayAfter, to: dayBefore });
      }
      if (p.validUntil > coveredUntil) coveredUntil = p.validUntil;
    }
    return {
      label,
      validUntil: coveredUntil,
      expired: today.getFullYear() > coveredUntil.getFullYear(),
      gaps,
    };
  };
  const own = portfolio.accounts.filter((a) => a.w_8ben_activated_at);
  const result = own.map((a) => entry(a.account_name, a));
  if (portfolio.w_8ben_activated_at) {
    result.push(
      entry(own.length ? "other accounts" : "all accounts", portfolio)
    );
  }
  return result;
}

export const DEFAULT_CASS_PROPORTION = 0.1;

export interface SellPnL {
  date: string;
  year: number;
  account: string;
  symbol: string;
  name: string;
  shares: number;
  sellPrice: number;
  sellValue: number;
  costBasis: number;
  /** Income tax withheld by the broker on this sell. */
  taxWithheld: number;
  grossProfit: number;
  netProfit: number;
  currency: CurrencySymbol;
  sellValueRon: number;
  costBasisRon: number;
  taxWithheldRon: number;
  grossProfitRon: number;
  netProfitRon: number;
  /** How long the oldest shares held had been held; null if none were. */
  holdingPeriod: HoldingPeriod | null;
  /** Rate brokers withhold on this gain (TAX_YEARS), or null if unknown. */
  expectedTaxRate: number | null;
  /** expectedTaxRate × gross profit (0 for a loss), in the trade currency. */
  expectedTaxWithheld: number;
  expectedTaxWithheldRon: number;
}

/** How far (in rate points) withheld tax may differ from the expected rate. */
export const TAX_MISMATCH_TOLERANCE = 0.005;

/**
 * True when the tax withheld on a sell doesn't match the expected rate:
 * off by more than TAX_MISMATCH_TOLERANCE of the gain, or tax on a loss.
 */
export function withheldTaxMismatch(s: SellPnL): boolean {
  if (s.grossProfit <= 0) return s.taxWithheld > 0;
  if (s.expectedTaxRate === null) return false;
  return (
    Math.abs(s.taxWithheld / s.grossProfit - s.expectedTaxRate) >
    TAX_MISMATCH_TOLERANCE
  );
}

/**
 * Returns a record for every sell transaction with its realised gross/net
 * profit at average cost (per account + symbol). RON amounts use the BNR
 * yearly average of the sell's year.
 */
export function computeSellPnL(
  accounts: Account[],
  rates: ExchangeRates
): SellPnL[] {
  const results: SellPnL[] = [];

  for (const account of accounts) {
    const bySymbol = new Map<string, SecurityTransaction[]>();
    for (const tx of account.transactions) {
      if (tx.type !== "Buy" && tx.type !== "Sell") continue;
      const arr = bySymbol.get(tx.symbol) ?? [];
      arr.push(tx);
      bySymbol.set(tx.symbol, arr);
    }

    for (const [, txs] of bySymbol) {
      for (const { tx, costBasis, holdingPeriod } of matchAverageCost(txs)
        .sells) {
        const year = parseDate(tx.date).getFullYear();
        const sellValue = tx.shares * tx.price;
        const grossProfit = sellValue - costBasis;
        const netProfit = grossProfit - tx.taxWithheld;
        const toRon = (amount: number) =>
          toRonAtYearlyRate(amount, tx.currency, year, rates);
        const expectedTaxRate = holdingPeriod
          ? getTaxYear(year).rates.gainsAtSource[holdingPeriod]
          : null;
        const expectedTaxWithheld =
          expectedTaxRate !== null && grossProfit > 0
            ? expectedTaxRate * grossProfit
            : 0;

        results.push({
          date: tx.date,
          year,
          account: account.account_name,
          symbol: tx.symbol,
          name: tx.name,
          shares: tx.shares,
          sellPrice: tx.price,
          sellValue,
          costBasis,
          taxWithheld: tx.taxWithheld,
          grossProfit,
          netProfit,
          currency: tx.currency,
          sellValueRon: toRon(sellValue),
          costBasisRon: toRon(costBasis),
          taxWithheldRon: toRon(tx.taxWithheld),
          grossProfitRon: toRon(grossProfit),
          netProfitRon: toRon(netProfit),
          holdingPeriod,
          expectedTaxRate,
          expectedTaxWithheld,
          expectedTaxWithheldRon: toRon(expectedTaxWithheld),
        });
      }
    }
  }

  results.sort(
    (a, b) => parseDate(b.date).getTime() - parseDate(a.date).getTime()
  );
  return results;
}

/**
 * Compute the cumulated taxable income (in RON) for a given calendar year:
 *  - net dividends received that year (gross value - tax withheld)
 *  - net interest received that year (amount - tax withheld)
 *  - net profit of each profitable sell transaction of that year
 *    (only sells with grossProfit > 0 are included).
 */
export interface YearlyIncomeBreakdown {
  year: number;
  dividendsNetRon: number;
  interestNetRon: number;
  sellsNetRon: number;
  totalRon: number;
  profitableSellCount: number;
  dividendCount: number;
  interestCount: number;
}

export function computeYearlyIncome(
  accounts: Account[],
  sells: SellPnL[],
  year: number,
  rates: ExchangeRates
): YearlyIncomeBreakdown {
  let dividendsNetRon = 0;
  let dividendCount = 0;
  let interestNetRon = 0;
  let interestCount = 0;

  const toRon = (amount: number, currency: CurrencySymbol): number =>
    toRonAtYearlyRate(amount, currency, year, rates);

  for (const account of accounts) {
    for (const tx of account.transactions) {
      if (tx.type === "Dividend") {
        if (parseDate(tx.date).getFullYear() !== year) continue;
        dividendsNetRon += toRon(dividendNet(tx), tx.currency);
        dividendCount += 1;
      } else if (tx.type === "Interest") {
        if (parseDate(tx.date).getFullYear() !== year) continue;
        const net = tx.amount - tx.taxWithheld;
        interestNetRon += toRon(net, tx.currency);
        interestCount += 1;
      }
    }
  }

  let sellsNetRon = 0;
  let profitableSellCount = 0;
  for (const s of sells) {
    if (s.year !== year) continue;
    if (s.grossProfit <= 0) continue;
    sellsNetRon += s.netProfitRon;
    profitableSellCount += 1;
  }

  return {
    year,
    dividendsNetRon,
    interestNetRon,
    sellsNetRon,
    totalRon: dividendsNetRon + interestNetRon + sellsNetRon,
    profitableSellCount,
    dividendCount,
    interestCount,
  };
}

export type CassBracket = "below6" | "6to12" | "12to24" | "above24";

export interface CassResult {
  income: number;
  minimumWage: number;
  proportion: number;
  sixWages: number;
  twelveWages: number;
  twentyFourWages: number;
  bracket: CassBracket;
  tax: number;
}

/**
 * Implements the Romanian CASS tiering for capital/dividend income.
 * income + minimumWage must be in the same currency (RON).
 */
export function computeCassTax(
  income: number,
  minimumWage: number,
  proportion: number
): CassResult {
  const sixWages = 6 * minimumWage;
  const twelveWages = 12 * minimumWage;
  const twentyFourWages = 24 * minimumWage;

  let tax = 0;
  let bracket: CassBracket = "below6";

  if (income >= twentyFourWages) {
    tax = proportion * twentyFourWages;
    bracket = "above24";
  } else if (income >= twelveWages) {
    tax = proportion * twelveWages;
    bracket = "12to24";
  } else if (income >= sixWages) {
    tax = proportion * sixWages;
    bracket = "6to12";
  }

  return {
    income,
    minimumWage,
    proportion,
    sixWages,
    twelveWages,
    twentyFourWages,
    bracket,
    tax,
  };
}

/**
 * List of every calendar year with at least one transaction (any type).
 * Sorted ascending.
 */
export function collectTransactionYears(accounts: Account[]): number[] {
  const years = new Set<number>();
  for (const account of accounts) {
    for (const tx of account.transactions) {
      years.add(parseDate(tx.date).getFullYear());
    }
  }
  return Array.from(years).sort((a, b) => a - b);
}
