/**
 * Romanian tax rates by income year. Add a year here once its rates are
 * known (see the README's yearly checklist). The minimum wage used for CASS
 * has its own dated history in taxCalculator.ts.
 */
export interface TaxYearRates {
  /** Tax on dividends. */
  dividendRate: number;
  /** Tax on interest. */
  interestRate: number;
  /**
   * Tax withheld at source by Romanian brokers on gains from sells, by how
   * long the shares were held. Used to check the withheld amounts.
   */
  gainsAtSource: { underOneYear: number; overOneYear: number };
}

export const TAX_YEARS: Readonly<Record<number, TaxYearRates>> = {
  2024: {
    dividendRate: 0.08,
    interestRate: 0.1,
    gainsAtSource: { underOneYear: 0.03, overOneYear: 0.01 },
  },
  2025: {
    dividendRate: 0.1,
    interestRate: 0.1,
    gainsAtSource: { underOneYear: 0.03, overOneYear: 0.01 },
  },
  // Gains rates match what XTB and TradeVille withheld in 2026. The interest
  // rate is inferred from ING still withholding 10% in 2026: verify it.
  2026: {
    dividendRate: 0.16,
    interestRate: 0.1,
    gainsAtSource: { underOneYear: 0.06, overOneYear: 0.03 },
  },
};

export interface TaxYearLookup {
  /** The year that was asked for. */
  year: number;
  rates: TaxYearRates;
  /** The year whose rates are returned. */
  configuredYear: number;
  /** True when `year` has no entry and another year's rates are used. */
  isFallback: boolean;
}

const CONFIGURED_YEARS = Object.keys(TAX_YEARS)
  .map(Number)
  .sort((a, b) => a - b);

/**
 * Rates for an income year. A year without an entry uses the latest
 * configured year before it (or the earliest one, for years before the
 * table starts) and is flagged as a fallback so the UI can warn.
 */
export function getTaxYear(year: number): TaxYearLookup {
  const exact = TAX_YEARS[year];
  if (exact) {
    return { year, rates: exact, configuredYear: year, isFallback: false };
  }
  const before = CONFIGURED_YEARS.filter((y) => y < year);
  const configuredYear = before.length
    ? before[before.length - 1]!
    : CONFIGURED_YEARS[0]!;
  return {
    year,
    rates: TAX_YEARS[configuredYear]!,
    configuredYear,
    isFallback: true,
  };
}
