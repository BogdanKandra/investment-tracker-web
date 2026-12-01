import { useId, useMemo } from "react";
import TaxYearNotice from "../../components/common/TaxYearNotice";
import type { Position, ToDisplay } from "../../data/insights/positions";
import {
  lossHarvestCandidates,
  upcomingOneYearCrossings,
} from "../../data/insights/taxTiming";
import type { CurrencySymbol } from "../../types";
import { formatCurrency } from "../../utils/currency";
import { formatDate } from "../../utils/dates";
import {
  card,
  emptyState,
  fmtPct,
  fmtRate,
  rowClass,
  sectionTitle,
  subTitle,
  td,
  th,
} from "./shared";

const WINDOW_DAYS = 90;

interface TaxTimingSectionProps {
  positions: readonly Position[];
  today: Date;
  toDisplay: ToDisplay;
  displayCurrency: CurrencySymbol;
}

/**
 * When selling costs less tax: positions about to count as held over a
 * year, and positions at a loss (no tax at source on selling them).
 */
export default function TaxTimingSection({
  positions,
  today,
  toDisplay,
  displayCurrency,
}: TaxTimingSectionProps) {
  const titleId = useId();
  const fmt = (n: number) => formatCurrency(n, displayCurrency);
  const crossings = useMemo(
    () => upcomingOneYearCrossings(positions, today, toDisplay, WINDOW_DAYS),
    [positions, today, toDisplay]
  );
  const losses = useMemo(
    () => lossHarvestCandidates(positions, today),
    [positions, today]
  );

  return (
    <section
      id="tax-timing"
      aria-labelledby={titleId}
      className="mb-10 scroll-mt-4"
    >
      <h2 id={titleId} className={`${sectionTitle} mb-4`}>
        Tax-aware sell timing
      </h2>
      <TaxYearNotice year={today.getFullYear()} currencies={[]} />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className={card}>
          <h3 className={subTitle}>
            Held over a year within {WINDOW_DAYS} days
          </h3>
          <p className="text-xs text-muted mb-3">
            Brokers withhold less on a sell once the oldest shares held are a
            year old. Waiting until then lowers the tax on selling these
            positions (whole position, at today&apos;s price).
          </p>
          {crossings.length === 0 ? (
            <div className={emptyState}>
              No position with a gain reaches one year in the next {WINDOW_DAYS}{" "}
              days.
            </div>
          ) : (
            <div className="overflow-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className={th}>Symbol</th>
                    <th className={th}>Over a year from</th>
                    <th className={`${th} text-right`}>Gain</th>
                    <th className={`${th} text-right`}>Rate</th>
                    <th className={`${th} text-right`}>Saving</th>
                  </tr>
                </thead>
                <tbody>
                  {crossings.map((c) => (
                    <tr
                      key={`${c.position.account}-${c.position.symbol}`}
                      className={rowClass}
                    >
                      <td className={td}>
                        <div className="text-white font-medium">
                          {c.position.symbol}
                        </div>
                        <div className="text-xs text-muted">
                          {c.position.account}
                        </div>
                      </td>
                      <td className={td}>
                        <div className="text-white">
                          {formatDate(c.crossesOn)}
                        </div>
                        <div className="text-xs text-muted">
                          in {c.daysLeft} day{c.daysLeft === 1 ? "" : "s"}
                        </div>
                      </td>
                      <td className={`${td} text-right text-gain`}>
                        {formatCurrency(
                          c.position.unrealized,
                          c.position.currency
                        )}
                      </td>
                      <td className={`${td} text-right text-muted`}>
                        {fmtRate(c.rateNow)} → {fmtRate(c.rateAfter)}
                        {c.isFallback && "*"}
                      </td>
                      <td className={`${td} text-right text-white`}>
                        {fmt(c.savingDisplay)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {crossings.some((c) => c.isFallback) && (
                <p className="text-xs text-muted mt-2">
                  * A year without configured tax rates: another year&apos;s
                  rates are used.
                </p>
              )}
            </div>
          )}
        </div>

        <div className={card}>
          <h3 className={subTitle}>Positions at a loss</h3>
          <p className="text-xs text-muted mb-3">
            Selling at a loss owes no tax at source, so these can fund
            rebalancing buys without a tax cost. With tax withheld at source on
            each sell, the loss does not offset gains on other sells.
          </p>
          {losses.length === 0 ? (
            <div className={emptyState}>No position is at a loss.</div>
          ) : (
            <div className="overflow-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className={th}>Symbol</th>
                    <th className={th}>Account</th>
                    <th className={`${th} text-right`}>Loss</th>
                    <th className={`${th} text-right`}>Loss %</th>
                    <th className={th}>Held</th>
                  </tr>
                </thead>
                <tbody>
                  {losses.map((l) => (
                    <tr
                      key={`${l.position.account}-${l.position.symbol}`}
                      className={rowClass}
                    >
                      <td className={td}>
                        <div className="text-white font-medium">
                          {l.position.symbol}
                        </div>
                        <div className="text-xs text-muted">
                          {l.position.name}
                        </div>
                      </td>
                      <td className={`${td} text-muted`}>
                        {l.position.account}
                      </td>
                      <td className={`${td} text-right text-loss`}>
                        {fmt(l.lossDisplay)}
                      </td>
                      <td className={`${td} text-right text-loss`}>
                        {fmtPct(l.lossPct)}
                      </td>
                      <td className={`${td} text-muted`}>
                        {l.holdingPeriod === "overOneYear"
                          ? "Over a year"
                          : "Under a year"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
