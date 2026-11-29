/**
 * Downloads BNR's daily exchange rates for the given years and stores their
 * yearly averages (USD, EUR, DKK -> RON) in src/data/bnrYearlyAverages.json,
 * which the tax pages use.
 *
 * Usage:
 *   npm run update-bnr-rates             # last year and this year
 *   npm run update-bnr-rates 2024 2025   # specific years
 *
 * The current year's average is year-to-date (marked complete: false).
 * BNR's published annual figure can differ slightly; enter it in
 * OFFICIAL_YEARLY_AVERAGES (src/data/bnrRates.ts) to use it instead.
 */
import { readFileSync, writeFileSync, existsSync } from "fs";
import { resolve } from "path";
import { BNR_YEARLY_URL, parseBnrYearlyXml } from "../src/data/bnrXml";

const CURRENCIES = ["USD", "EUR", "DKK"];
const OUT = resolve(process.cwd(), "src/data/bnrYearlyAverages.json");

const thisYear = new Date().getFullYear();
const years = process.argv.slice(2).map(Number);
if (years.some((y) => !Number.isInteger(y) || y < 2005 || y > thisYear)) {
  console.error(`Years must be between 2005 and ${thisYear}.`);
  process.exit(1);
}
if (years.length === 0) years.push(thisYear - 1, thisYear);

const data: Record<string, unknown> = existsSync(OUT)
  ? JSON.parse(readFileSync(OUT, "utf8"))
  : {};

for (const year of years) {
  const url = BNR_YEARLY_URL(year);
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`${year}: HTTP ${res.status} from ${url}`);
    process.exit(1);
  }
  const { days, lastDate, averages } = parseBnrYearlyXml(
    await res.text(),
    CURRENCIES
  );
  const missing = CURRENCIES.filter((c) => !(c in averages));
  if (days === 0 || !lastDate || missing.length > 0) {
    console.error(
      `${year}: unexpected file (days=${days}, missing ${missing.join(", ") || "none"})`
    );
    process.exit(1);
  }
  const rates = Object.fromEntries(
    CURRENCIES.map((c) => [c, Number(averages[c]!.toFixed(4))])
  );
  data[String(year)] = {
    rates,
    days,
    lastDate,
    complete: year < thisYear,
    source: url,
  };
  const summary = CURRENCIES.map((c) => `${c} ${rates[c]}`).join(", ");
  console.log(
    `${year}: ${summary} (${days} days through ${lastDate}${year < thisYear ? "" : ", year-to-date"})`
  );
}

const sorted = Object.fromEntries(
  Object.entries(data).sort(([a], [b]) => Number(a) - Number(b))
);
writeFileSync(OUT, JSON.stringify(sorted, null, 2) + "\n");
console.log(`Wrote ${OUT}`);
