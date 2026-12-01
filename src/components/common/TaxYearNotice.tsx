import { getTaxYear } from "../../data/taxYears";
import { yearlyRateIssues } from "../../data/bnrRates";
import { currencyLabel } from "../../utils/currency";
import type { CurrencySymbol } from "../../types";

interface TaxYearNoticeProps {
  /** Income year the section's figures are for. */
  year: number;
  /** Currencies of the amounts converted to RON. */
  currencies: Iterable<CurrencySymbol>;
  /** Whether the section uses the tax-rate table (CASS does not). */
  usesTaxRates?: boolean;
}

/**
 * Says when a tax section's figures are estimates: the year's tax rates are
 * not configured yet, or its BNR yearly average is missing or year-to-date.
 */
export default function TaxYearNotice({
  year,
  currencies,
  usesTaxRates = true,
}: TaxYearNoticeProps) {
  const messages: string[] = [];

  const tax = getTaxYear(year);
  if (usesTaxRates && tax.isFallback) {
    messages.push(
      `No ${year} tax rates configured; using ${tax.configuredYear}'s rates.`
    );
  }

  const fx = yearlyRateIssues(year, currencies);
  const list = (cs: CurrencySymbol[]) => cs.map(currencyLabel).join(", ");
  if (fx.missing.length > 0) {
    messages.push(
      `No BNR ${year} average for ${list(fx.missing)}: today's rate is used, so RON amounts are estimates. Run npm run update-bnr-rates ${year}.`
    );
  }
  if (fx.yearToDate.length > 0) {
    messages.push(
      `The ${year} BNR average for ${list(fx.yearToDate)} covers the year only through ${fx.through}; RON amounts will change until the year ends.`
    );
  }

  if (messages.length === 0) return null;
  return (
    <div
      role="status"
      className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-300 space-y-1"
    >
      {messages.map((m) => (
        <p key={m}>Estimate: {m}</p>
      ))}
    </div>
  );
}
