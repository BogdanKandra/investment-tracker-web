import { useId, useMemo, useState } from "react";
import StatsCard from "../../components/common/StatsCard";
import SortableTh from "../../components/common/SortableTh";
import { useTableSort } from "../../hooks/useTableSort";
import type { ToDisplay } from "../../data/insights/positions";
import {
  holdingReturns,
  portfolioReturn,
  type HoldingReturn,
  type ReturnResult,
} from "../../data/insights/xirr";
import type { CurrencySymbol, Holding } from "../../types";
import { formatCurrency } from "../../utils/currency";
import { formatPercent } from "../../utils/numbers";
import {
  card,
  emptyState,
  rowClass,
  sectionTitle,
  subTitle,
  td,
  th,
} from "./shared";

interface ReturnsSectionProps {
  currentHoldings: readonly Holding[];
  formerHoldings: readonly Holding[];
  prices: ReadonlyMap<string, number>;
  today: Date;
  toDisplay: ToDisplay;
  displayCurrency: CurrencySymbol;
}

function fmtReturn(r: Pick<ReturnResult, "rate">): string {
  return r.rate === null ? "—" : formatPercent(r.rate * 100);
}

function returnLabel(r: ReturnResult): string {
  if (r.rate === null) return "not enough cash flows";
  return r.annualized
    ? "per year"
    : `over ${Math.round(r.spanDays)} days (not annualised)`;
}

type ReturnSortKey = "symbol" | "invested" | "pnl" | "rate";

/**
 * Money-weighted returns (XIRR): what the money put in earned per year,
 * counting when it went in and came out (buys, sells, dividends, and the
 * current value), and which holdings added or lost the most.
 */
export default function ReturnsSection({
  currentHoldings,
  formerHoldings,
  prices,
  today,
  toDisplay,
  displayCurrency,
}: ReturnsSectionProps) {
  const titleId = useId();
  const [includeClosed, setIncludeClosed] = useState(false);
  const fmt = (n: number) => formatCurrency(n, displayCurrency);

  const all = useMemo(
    () => [...currentHoldings, ...formerHoldings],
    [currentHoldings, formerHoldings]
  );
  const total = useMemo(
    () => portfolioReturn(all, prices, today, toDisplay),
    [all, prices, today, toDisplay]
  );
  const rows = useMemo(
    () =>
      holdingReturns(
        includeClosed ? all : currentHoldings,
        prices,
        today,
        toDisplay
      ),
    [includeClosed, all, currentHoldings, prices, today, toDisplay]
  );
  const contributors = [...rows]
    .filter((r) => r.totalPnLDisplay > 0)
    .sort((a, b) => b.totalPnLDisplay - a.totalPnLDisplay)
    .slice(0, 5);
  const detractors = [...rows]
    .filter((r) => r.totalPnLDisplay < 0)
    .sort((a, b) => a.totalPnLDisplay - b.totalPnLDisplay)
    .slice(0, 5);

  const comparators = useMemo(
    () => ({
      symbol: (a: HoldingReturn, b: HoldingReturn) =>
        a.symbol.localeCompare(b.symbol),
      invested: (a: HoldingReturn, b: HoldingReturn) =>
        toDisplay(a.invested, a.currency) - toDisplay(b.invested, b.currency),
      pnl: (a: HoldingReturn, b: HoldingReturn) =>
        a.totalPnLDisplay - b.totalPnLDisplay,
      rate: (a: HoldingReturn, b: HoldingReturn) =>
        (a.rate ?? -Infinity) - (b.rate ?? -Infinity),
    }),
    [toDisplay]
  );
  const sort = useTableSort<HoldingReturn, ReturnSortKey>(
    rows,
    comparators,
    "pnl"
  );

  return (
    <section
      id="returns"
      aria-labelledby={titleId}
      className="mb-10 scroll-mt-4"
    >
      <h2 id={titleId} className={`${sectionTitle} mb-4`}>
        Returns
      </h2>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <StatsCard
          label="Money-weighted return"
          value={fmtReturn(total)}
          subValue={returnLabel(total)}
          trend={
            total.rate === null ? "neutral" : total.rate >= 0 ? "up" : "down"
          }
        />
        <StatsCard
          label="Total P&L"
          value={fmt(total.totalPnL)}
          subValue="gains, dividends, after fees and tax"
          trend={total.totalPnL >= 0 ? "up" : "down"}
        />
        <StatsCard label="Paid in" value={fmt(total.invested)} />
      </div>
      <p className="text-xs text-muted mb-4">
        Buys (with commission) count as money in; sells (after tax withheld),
        dividends (net) and today&apos;s value as money out. The portfolio
        figure converts everything at today&apos;s exchange rates and leaves out
        cash and interest; each holding&apos;s return is in its own currency.
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <MoversCard
          title="Top contributors"
          rows={contributors}
          fmt={fmt}
          empty="No holding has made money yet."
        />
        <MoversCard
          title="Top detractors"
          rows={detractors}
          fmt={fmt}
          empty="No holding has lost money."
        />
      </div>

      <div className={card}>
        <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
          <h3 className={`${subTitle} mb-0`}>By holding</h3>
          <label className="flex items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={includeClosed}
              onChange={(e) => setIncludeClosed(e.target.checked)}
            />
            Include closed positions
          </label>
        </div>
        {rows.length === 0 ? (
          <div className={emptyState}>No holdings.</div>
        ) : (
          <div className="overflow-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-white/10">
                  <SortableTh sort={sort} sortKey="symbol" className={th}>
                    Symbol
                  </SortableTh>
                  <SortableTh
                    sort={sort}
                    sortKey="invested"
                    className={`${th} text-right`}
                  >
                    Paid in
                  </SortableTh>
                  <SortableTh
                    sort={sort}
                    sortKey="pnl"
                    className={`${th} text-right`}
                  >
                    Total P&amp;L
                  </SortableTh>
                  <SortableTh
                    sort={sort}
                    sortKey="rate"
                    className={`${th} text-right`}
                  >
                    Return
                  </SortableTh>
                </tr>
              </thead>
              <tbody>
                {sort.sorted.map((r) => (
                  <tr key={r.symbol} className={rowClass}>
                    <td className={td}>
                      <div className="text-white font-medium">
                        {r.symbol}
                        {r.closed && (
                          <span className="ml-2 text-xs text-muted">
                            closed
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted">{r.name}</div>
                    </td>
                    <td className={`${td} text-right text-white`}>
                      {formatCurrency(r.invested, r.currency)}
                    </td>
                    <td
                      className={`${td} text-right ${r.totalPnL >= 0 ? "text-gain" : "text-loss"}`}
                    >
                      {formatCurrency(r.totalPnL, r.currency)}
                    </td>
                    <td className={`${td} text-right`}>
                      <span
                        className={
                          r.rate === null
                            ? "text-muted"
                            : r.rate >= 0
                              ? "text-gain"
                              : "text-loss"
                        }
                      >
                        {fmtReturn(r)}
                      </span>
                      <div className="text-xs text-muted">
                        {r.rate === null
                          ? ""
                          : r.annualized
                            ? "per year"
                            : "not annualised"}
                        {r.valuedAtCost && " · at cost"}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function MoversCard({
  title,
  rows,
  fmt,
  empty,
}: {
  title: string;
  rows: HoldingReturn[];
  fmt: (n: number) => string;
  empty: string;
}) {
  return (
    <div className={card}>
      <h3 className={subTitle}>{title}</h3>
      {rows.length === 0 ? (
        <div className={emptyState}>{empty}</div>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.symbol} className="flex justify-between text-sm gap-3">
              <span className="text-white">
                {r.symbol} <span className="text-xs text-muted">{r.name}</span>
              </span>
              <span
                className={`tabular-nums ${r.totalPnLDisplay >= 0 ? "text-gain" : "text-loss"}`}
              >
                {fmt(r.totalPnLDisplay)}
                <span className="text-xs text-muted ml-2">{fmtReturn(r)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
