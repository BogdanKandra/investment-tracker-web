import { useId, useMemo } from "react";
import StatsCard from "../../components/common/StatsCard";
import W8benValidityNote from "../../components/common/W8benValidityNote";
import type { Position, ToDisplay } from "../../data/insights/positions";
import {
  dividendOutlook,
  w8benAlerts,
  type W8benAlert,
} from "../../data/insights/dividendOutlook";
import { hasW8ben } from "../../data/taxCalculator";
import type { Account, CurrencySymbol, PortfolioData } from "../../types";
import { formatCurrency } from "../../utils/currency";
import { formatDate } from "../../utils/dates";
import { formatShares } from "../../utils/numbers";
import {
  card,
  emptyState,
  fmtPct,
  rowClass,
  sectionTitle,
  subTitle,
  td,
  th,
} from "./shared";

interface DividendOutlookSectionProps {
  portfolio: PortfolioData;
  accounts: readonly Account[];
  positions: readonly Position[];
  today: Date;
  toDisplay: ToDisplay;
  displayCurrency: CurrencySymbol;
}

function alertText(a: W8benAlert, fmt: (n: number) => string): string {
  const who = a.accounts.join(", ");
  const cost =
    a.extraTaxPerYear > 0
      ? ` Without one, US dividends cost about ${fmt(a.extraTaxPerYear)} more tax a year.`
      : "";
  if (a.status === "missing") {
    return `No W-8BEN on file for ${who}: US dividends are taxed at 30% instead of 10%.${cost}`;
  }
  if (a.status === "expired") {
    return `The W-8BEN for ${who} expired on ${formatDate(a.validUntil!)}. File a new one with the broker.${cost}`;
  }
  return `The W-8BEN for ${who} expires on ${formatDate(a.validUntil!)} (in ${a.daysLeft} days). Renew it in time.${cost}`;
}

/**
 * Dividend income of the last 12 months, what the current holdings would
 * pay over the next 12 at the same per-share amounts, and W-8BEN alerts.
 */
export default function DividendOutlookSection({
  portfolio,
  accounts,
  positions,
  today,
  toDisplay,
  displayCurrency,
}: DividendOutlookSectionProps) {
  const titleId = useId();
  const fmt = (n: number) => formatCurrency(n, displayCurrency);
  const outlook = useMemo(
    () => dividendOutlook(accounts, positions, today, toDisplay),
    [accounts, positions, today, toDisplay]
  );
  const alerts = useMemo(
    () => w8benAlerts(portfolio, accounts, outlook.rows, today),
    [portfolio, accounts, outlook.rows, today]
  );

  return (
    <section
      id="dividends"
      aria-labelledby={titleId}
      className="mb-10 scroll-mt-4"
    >
      <h2 id={titleId} className={`${sectionTitle} mb-4`}>
        Dividend income outlook
      </h2>

      {alerts.length > 0 && (
        <div className="space-y-2 mb-4">
          {alerts.map((a) => (
            <div
              key={`${a.status}-${a.accounts.join()}`}
              role={a.status === "expiring" ? "status" : "alert"}
              className={`rounded-lg border px-4 py-2 text-sm ${
                a.status === "expiring"
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  : "border-red-500/40 bg-red-500/10 text-red-300"
              }`}
            >
              {alertText(a, fmt)}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <StatsCard
          label="Received, last 12 months"
          value={fmt(outlook.totals.receivedNetT12m)}
          subValue={`${fmt(outlook.totals.receivedGrossT12m)} gross`}
        />
        <StatsCard
          label="Projected, next 12 months"
          value={fmt(outlook.totals.projectedNet)}
          subValue={`${fmt(outlook.totals.projectedGross)} gross`}
        />
        <StatsCard
          label="Dividend yield"
          value={fmtPct(outlook.totals.yieldPct, 2)}
          subValue="projected gross / holdings value"
        />
      </div>

      <div className={card}>
        <h3 className={subTitle}>By holding</h3>
        {outlook.rows.length === 0 ? (
          <div className={emptyState}>
            No current holding paid a dividend in the last 12 months.
          </div>
        ) : (
          <div className="overflow-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-white/10">
                  <th className={th}>Symbol</th>
                  <th className={th}>Account</th>
                  <th className={`${th} text-right`}>Payments</th>
                  <th className={`${th} text-right`}>Per share (12 m)</th>
                  <th className={`${th} text-right`}>Shares</th>
                  <th className={`${th} text-right`}>Projected gross</th>
                  <th className={`${th} text-right`}>Projected net</th>
                  <th className={`${th} text-right`}>Yield</th>
                </tr>
              </thead>
              <tbody>
                {outlook.rows.map((r) => (
                  <tr key={`${r.account}-${r.symbol}`} className={rowClass}>
                    <td className={td}>
                      <div className="text-white font-medium">{r.symbol}</div>
                      <div className="text-xs text-muted">{r.name}</div>
                    </td>
                    <td className={`${td} text-muted`}>{r.account}</td>
                    <td className={`${td} text-right text-muted`}>
                      {r.payments}
                    </td>
                    <td className={`${td} text-right text-white`}>
                      {formatCurrency(r.perShareT12m, r.currency)}
                    </td>
                    <td className={`${td} text-right text-muted`}>
                      {formatShares(r.shares)}
                    </td>
                    <td className={`${td} text-right text-white`}>
                      {formatCurrency(r.projectedGross, r.currency)}
                    </td>
                    <td className={`${td} text-right text-gain`}>
                      {formatCurrency(r.projectedNet, r.currency)}
                    </td>
                    <td className={`${td} text-right text-white`}>
                      {r.yieldPct === null ? "—" : fmtPct(r.yieldPct, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted mt-3">
          Assumes each holding pays the same per share over the next 12 months
          as over the last 12. Net is after tax withheld at source and broker
          charges at the last 12 months&apos; ratio; any Romanian top-up tax is
          not included.
        </p>
        {hasW8ben(portfolio) && (
          <W8benValidityNote
            portfolio={portfolio}
            className="text-xs text-muted mt-2"
          />
        )}
      </div>
    </section>
  );
}
