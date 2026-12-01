/**
 * Parser for BNR's yearly exchange-rate files
 * (https://curs.bnr.ro/files/xml/years/nbrfxratesYYYY.xml). Kept free of
 * other imports so scripts/update-bnr-rates.ts can use it under Node.
 */

export const BNR_YEARLY_URL = (year: number) =>
  `https://curs.bnr.ro/files/xml/years/nbrfxrates${year}.xml`;

export interface BnrYearParse {
  /** Number of days with rates in the file. */
  days: number;
  /** Last date with rates (YYYY-MM-DD), or null for an empty file. */
  lastDate: string | null;
  /** Average RON value of one unit of each currency, over the days quoted. */
  averages: Record<string, number>;
}

const CUBE = /<Cube date="(\d{4}-\d{2}-\d{2})">([\s\S]*?)<\/Cube>/g;
const RATE = /<Rate currency="([A-Z]{3})"(?:\s+multiplier="(\d+)")?>([\d.]+)<\/Rate>/g;

/**
 * Averages the daily rates of the given currencies. A rate with a
 * `multiplier` (e.g. 100 HUF) is converted to the value of one unit.
 */
export function parseBnrYearlyXml(
  xml: string,
  currencies: readonly string[]
): BnrYearParse {
  const sums = new Map<string, { sum: number; n: number }>();
  let days = 0;
  let lastDate: string | null = null;

  for (const [, date, body] of xml.matchAll(CUBE)) {
    days++;
    if (!lastDate || date! > lastDate) lastDate = date!;
    for (const [, currency, multiplier, value] of body!.matchAll(RATE)) {
      if (!currencies.includes(currency!)) continue;
      const perUnit = Number(value) / (multiplier ? Number(multiplier) : 1);
      const entry = sums.get(currency!) ?? { sum: 0, n: 0 };
      entry.sum += perUnit;
      entry.n++;
      sums.set(currency!, entry);
    }
  }

  const averages: Record<string, number> = {};
  for (const [currency, { sum, n }] of sums) averages[currency] = sum / n;
  return { days, lastDate, averages };
}
