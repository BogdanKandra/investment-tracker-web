import { useMemo, useState } from "react";
import { usePortfolio } from "../../context/usePortfolio";
import StatsCard from "../../components/common/StatsCard";
import {
  formatCurrency,
  convertCurrency,
  currencyLabel,
} from "../../utils/currency";
import { formatDateStr, parseDate } from "../../utils/dates";
import { formatShares } from "../../utils/numbers";
import {
  withheldTaxMismatch,
  TAX_MISMATCH_TOLERANCE,
  type SellPnL,
} from "../../data/taxCalculator";
import { getTaxYear } from "../../data/taxYears";
import type { CurrencySymbol } from "../../types";
import { useTableSort } from "../../hooks/useTableSort";
import { thSortable } from "./shared";
import SortableTh from "../../components/common/SortableTh";
import TaxYearNotice from "../../components/common/TaxYearNotice";

type SellSortKey =
  | "date"
  | "symbol"
  | "account"
  | "shares"
  | "sellValue"
  | "costBasis"
  | "fee"
  | "expected"
  | "grossProfit"
  | "netProfit";

const SELL_COMPARATORS: Record<
  SellSortKey,
  (a: SellPnL, b: SellPnL) => number
> = {
  date: (a, b) => parseDate(a.date).getTime() - parseDate(b.date).getTime(),
  symbol: (a, b) => a.symbol.localeCompare(b.symbol),
  account: (a, b) => a.account.localeCompare(b.account),
  shares: (a, b) => a.shares - b.shares,
  sellValue: (a, b) => a.sellValueRon - b.sellValueRon,
  costBasis: (a, b) => a.costBasisRon - b.costBasisRon,
  fee: (a, b) => a.taxWithheldRon - b.taxWithheldRon,
  expected: (a, b) => a.expectedTaxWithheldRon - b.expectedTaxWithheldRon,
  grossProfit: (a, b) => a.grossProfitRon - b.grossProfitRon,
  netProfit: (a, b) => a.netProfitRon - b.netProfitRon,
};

const pct = (rate: number) => `${(rate * 100).toFixed(1)}%`;

/** Explains a mismatch between withheld and expected tax on one sell. */
function mismatchTitle(s: SellPnL): string {
  if (s.grossProfit <= 0) return "Tax was withheld on a loss";
  const held =
    s.holdingPeriod === "overOneYear"
      ? "held a year or more"
      : "held under a year";
  return `Withheld ${pct(s.taxWithheld / s.grossProfit)} of the gain; expected ${pct(
    s.expectedTaxRate ?? 0
  )} (${held})`;
}

export default function SellPnlSection({ sells }: { sells: SellPnL[] }) {
  const { rates } = usePortfolio();

  const sellYears = useMemo(() => {
    const s = new Set<number>(sells.map((x) => x.year));
    return Array.from(s).sort((a, b) => b - a);
  }, [sells]);

  const currentYear = new Date().getFullYear();
  const [pnlYear, setPnlYear] = useState<number>(
    sellYears.includes(currentYear)
      ? currentYear
      : (sellYears[0] ?? currentYear)
  );

  const filteredSells = useMemo(
    () => sells.filter((s) => s.year === pnlYear),
    [sells, pnlYear]
  );

  const [pnlCurrency, setPnlCurrency] = useState<CurrencySymbol>("RON");

  // RON figures use the BNR yearly average (computed in computeSellPnL);
  // other display currencies convert the trade-currency amount at today's rate.
  const money = (native: number, ron: number, currency: CurrencySymbol) =>
    pnlCurrency === "RON"
      ? ron
      : convertCurrency(native, currency, pnlCurrency, rates);

  const pnlTotals = useMemo(() => {
    const inPnl = (native: number, ron: number, currency: CurrencySymbol) =>
      pnlCurrency === "RON"
        ? ron
        : convertCurrency(native, currency, pnlCurrency, rates);
    let gross = 0;
    let net = 0;
    let fees = 0;
    let expected = 0;
    for (const s of filteredSells) {
      gross += inPnl(s.grossProfit, s.grossProfitRon, s.currency);
      net += inPnl(s.netProfit, s.netProfitRon, s.currency);
      fees += inPnl(s.taxWithheld, s.taxWithheldRon, s.currency);
      expected += inPnl(
        s.expectedTaxWithheld,
        s.expectedTaxWithheldRon,
        s.currency
      );
    }
    return { gross, net, fees, expected };
  }, [filteredSells, pnlCurrency, rates]);

  const mismatches = useMemo(
    () => filteredSells.filter(withheldTaxMismatch),
    [filteredSells]
  );

  const sellSort = useTableSort(filteredSells, SELL_COMPARATORS, "date");

  const fmtPnl = (value: number): string => formatCurrency(value, pnlCurrency);
  const gains = getTaxYear(pnlYear).rates.gainsAtSource;

  return (
    <section className="mb-10">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Realised Profit &amp; Loss
          </h2>
          <p className="text-sm text-muted mt-1">
            Gross vs net (after income tax) profit for every sell, at average
            cost. Expected tax is what brokers withhold at source in {pnlYear}:{" "}
            <span className="text-white">{pct(gains.underOneYear)}</span> of the
            gain if held under a year,{" "}
            <span className="text-white">{pct(gains.overOneYear)}</span>{" "}
            otherwise.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <label className="flex items-center gap-2 text-sm text-muted">
            Currency
            <select
              value={pnlCurrency}
              onChange={(e) => setPnlCurrency(e.target.value as CurrencySymbol)}
              className="bg-card border border-white/10 text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              {(["RON", "$", "€"] as const).map((c) => (
                <option key={c} value={c}>
                  {currencyLabel(c)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-muted">
            Year
            <select
              value={pnlYear}
              onChange={(e) => setPnlYear(Number(e.target.value))}
              className="bg-card border border-white/10 text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              {sellYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <TaxYearNotice
        year={pnlYear}
        currencies={filteredSells.map((s) => s.currency)}
      />

      {mismatches.length > 0 && (
        <div
          role="status"
          className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-300"
        >
          {mismatches.length} of {filteredSells.length} sells in {pnlYear} have
          withheld tax more than {pct(TAX_MISMATCH_TOLERANCE)} away from the
          expected rate (highlighted below). Check those transactions, or the
          rates for {pnlYear} in TAX_YEARS.
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
        <StatsCard
          label="Sell Transactions (incl. losses)"
          value={filteredSells.length.toString()}
        />
        <StatsCard
          label="Income Tax Paid"
          value={fmtPnl(pnlTotals.fees)}
          subValue={`Expected: ${fmtPnl(pnlTotals.expected)}`}
        />
        <StatsCard
          label="Gross Profit"
          value={fmtPnl(pnlTotals.gross)}
          trend={pnlTotals.gross >= 0 ? "up" : "down"}
        />
        <StatsCard
          label="Net Profit"
          value={fmtPnl(pnlTotals.net)}
          trend={pnlTotals.net >= 0 ? "up" : "down"}
        />
      </div>

      <div className="bg-card rounded-xl border border-white/5 overflow-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-white/10">
              <SortableTh sort={sellSort} sortKey="date" className={thSortable}>
                Date
              </SortableTh>
              <SortableTh
                sort={sellSort}
                sortKey="symbol"
                className={thSortable}
              >
                Symbol
              </SortableTh>
              <th className="py-2 px-3 text-xs text-muted uppercase tracking-wide">
                Name
              </th>
              <SortableTh
                sort={sellSort}
                sortKey="account"
                className={thSortable}
              >
                Account
              </SortableTh>
              <SortableTh
                sort={sellSort}
                sortKey="shares"
                className={`${thSortable} text-right`}
              >
                Shares
              </SortableTh>
              <SortableTh
                sort={sellSort}
                sortKey="sellValue"
                className={`${thSortable} text-right`}
              >
                Sell Value
              </SortableTh>
              <SortableTh
                sort={sellSort}
                sortKey="costBasis"
                className={`${thSortable} text-right`}
              >
                Cost Basis
              </SortableTh>
              <SortableTh
                sort={sellSort}
                sortKey="fee"
                className={`${thSortable} text-right`}
              >
                Income Tax
              </SortableTh>
              <SortableTh
                sort={sellSort}
                sortKey="expected"
                className={`${thSortable} text-right`}
              >
                Expected Tax
              </SortableTh>
              <SortableTh
                sort={sellSort}
                sortKey="grossProfit"
                className={`${thSortable} text-right`}
              >
                Gross Profit
              </SortableTh>
              <SortableTh
                sort={sellSort}
                sortKey="netProfit"
                className={`${thSortable} text-right`}
              >
                Net Profit
              </SortableTh>
            </tr>
          </thead>
          <tbody>
            {sellSort.sorted.map((s, i) => {
              const mismatch = withheldTaxMismatch(s);
              return (
                <tr
                  key={`${s.date}-${s.symbol}-${s.account}-${i}`}
                  className={`border-b border-white/5 hover:bg-white/5 ${
                    mismatch ? "bg-amber-500/5" : ""
                  }`}
                >
                  <td className="py-2.5 px-3 text-sm text-white whitespace-nowrap">
                    {formatDateStr(s.date)}
                  </td>
                  <td className="py-2.5 px-3 text-sm text-white font-medium">
                    {s.symbol}
                  </td>
                  <td className="py-2.5 px-3 text-sm text-muted truncate max-w-[150px]">
                    {s.name}
                  </td>
                  <td className="py-2.5 px-3 text-sm text-muted">
                    {s.account}
                  </td>
                  <td className="py-2.5 px-3 text-sm text-right">
                    {formatShares(s.shares)}
                  </td>
                  <td className="py-2.5 px-3 text-sm text-right">
                    {fmtPnl(money(s.sellValue, s.sellValueRon, s.currency))}
                  </td>
                  <td className="py-2.5 px-3 text-sm text-right text-muted">
                    {fmtPnl(money(s.costBasis, s.costBasisRon, s.currency))}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-sm text-right ${
                      mismatch ? "text-amber-300" : "text-muted"
                    }`}
                    title={mismatch ? mismatchTitle(s) : undefined}
                  >
                    {s.taxWithheld > 0
                      ? fmtPnl(
                          money(s.taxWithheld, s.taxWithheldRon, s.currency)
                        )
                      : "-"}
                  </td>
                  <td className="py-2.5 px-3 text-sm text-right text-muted">
                    {s.expectedTaxWithheld > 0
                      ? fmtPnl(
                          money(
                            s.expectedTaxWithheld,
                            s.expectedTaxWithheldRon,
                            s.currency
                          )
                        )
                      : "-"}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-sm text-right font-medium ${
                      s.grossProfit >= 0 ? "text-gain" : "text-loss"
                    }`}
                  >
                    {fmtPnl(money(s.grossProfit, s.grossProfitRon, s.currency))}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-sm text-right font-medium ${
                      s.netProfit >= 0 ? "text-gain" : "text-loss"
                    }`}
                  >
                    {fmtPnl(money(s.netProfit, s.netProfitRon, s.currency))}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {filteredSells.length > 0 && (
            <tfoot>
              <tr className="bg-white/5">
                <td
                  colSpan={7}
                  className="py-2.5 px-3 text-sm font-semibold text-white text-right"
                >
                  Total for {pnlYear} ({currencyLabel(pnlCurrency)})
                </td>
                <td className="py-2.5 px-3 text-sm text-right text-muted font-medium">
                  {fmtPnl(pnlTotals.fees)}
                </td>
                <td className="py-2.5 px-3 text-sm text-right text-muted font-medium">
                  {fmtPnl(pnlTotals.expected)}
                </td>
                <td
                  className={`py-2.5 px-3 text-sm text-right font-semibold ${
                    pnlTotals.gross >= 0 ? "text-gain" : "text-loss"
                  }`}
                >
                  {fmtPnl(pnlTotals.gross)}
                </td>
                <td
                  className={`py-2.5 px-3 text-sm text-right font-semibold ${
                    pnlTotals.net >= 0 ? "text-gain" : "text-loss"
                  }`}
                >
                  {fmtPnl(pnlTotals.net)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        {filteredSells.length === 0 && (
          <div className="text-center text-muted py-8 text-sm">
            No sell transactions in {pnlYear}
          </div>
        )}
      </div>
    </section>
  );
}
