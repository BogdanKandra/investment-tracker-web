import { useId, useMemo } from "react";
import StatsCard from "../../components/common/StatsCard";
import {
  groupBySymbol,
  type CashRow,
  type Position,
} from "../../data/insights/positions";
import {
  concentrationWarnings,
  effectiveHoldings,
  exposureBy,
  hhi,
  type ExposureRow,
} from "../../data/insights/concentration";
import type { CurrencySymbol } from "../../types";
import { currencyLabel, formatCurrency } from "../../utils/currency";
import {
  card,
  emptyState,
  fmtPct,
  rowClass,
  sectionTitle,
  subTitle,
  td,
  th,
  warningBox,
} from "./shared";

interface ConcentrationSectionProps {
  positions: readonly Position[];
  cash: readonly CashRow[];
  positionLimitPct: number;
  currencyLimitPct: number;
  displayCurrency: CurrencySymbol;
}

/**
 * How concentrated the holdings are, and the exposure by country, sector,
 * industry, currency and account.
 */
export default function ConcentrationSection({
  positions,
  cash,
  positionLimitPct,
  currencyLimitPct,
  displayCurrency,
}: ConcentrationSectionProps) {
  const titleId = useId();
  const fmt = (n: number) => formatCurrency(n, displayCurrency);

  const data = useMemo(() => {
    const groups = groupBySymbol(positions).sort(
      (a, b) => b.valueDisplay - a.valueDisplay
    );
    const securities = groups.reduce((s, g) => s + g.valueDisplay, 0);
    const index = hhi(groups.map((g) => g.valueDisplay));
    const withCash = [
      ...positions.map((p) => ({
        currency: p.currency,
        account: p.account,
        value: p.valueDisplay,
      })),
      ...cash.map((c) => ({
        currency: c.currency,
        account: c.account,
        value: c.cashDisplay,
      })),
    ];
    const currencies = exposureBy(
      withCash,
      (i) => i.currency,
      (i) => i.value
    );
    return {
      groups,
      securities,
      index,
      countries: exposureBy(
        positions,
        (p) => p.country,
        (p) => p.valueDisplay
      ),
      sectors: exposureBy(
        positions,
        (p) => p.sector,
        (p) => p.valueDisplay
      ),
      industries: exposureBy(
        positions,
        (p) => p.industry,
        (p) => p.valueDisplay
      ),
      currencies,
      accounts: exposureBy(
        withCash,
        (i) => i.account,
        (i) => i.value
      ),
      warnings: concentrationWarnings(groups, currencies, {
        positionPct: Number.isFinite(positionLimitPct) ? positionLimitPct : 100,
        currencyPct: Number.isFinite(currencyLimitPct) ? currencyLimitPct : 100,
      }),
    };
  }, [positions, cash, positionLimitPct, currencyLimitPct]);

  const weight = (v: number) =>
    data.securities > 0 ? (v / data.securities) * 100 : 0;
  const top = data.groups.slice(0, 10).map((g, i, list) => ({
    ...g,
    weight: weight(g.valueDisplay),
    cumulative: list
      .slice(0, i + 1)
      .reduce((s, x) => s + weight(x.valueDisplay), 0),
  }));
  const largest = data.groups[0];
  const top5 = data.groups
    .slice(0, 5)
    .reduce((s, g) => s + weight(g.valueDisplay), 0);

  return (
    <section
      id="concentration"
      aria-labelledby={titleId}
      className="mb-10 scroll-mt-4"
    >
      <h2 id={titleId} className={`${sectionTitle} mb-4`}>
        Concentration &amp; exposure
      </h2>

      {data.warnings.length > 0 && (
        <div role="status" className={`${warningBox} mb-4 space-y-1`}>
          {data.warnings.map((w) => (
            <p key={`${w.kind}-${w.key}`}>
              {w.kind === "position"
                ? `${w.key} is ${fmtPct(w.weight)} of the securities, above the ${fmtPct(w.limit, 0)} position limit.`
                : `${fmtPct(w.weight)} of the portfolio is in ${currencyLabel(w.key as CurrencySymbol)}, above the ${fmtPct(w.limit, 0)} currency limit.`}
            </p>
          ))}
        </div>
      )}

      {data.groups.length === 0 ? (
        <div className={`${card} ${emptyState}`}>No current holdings.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatsCard label="Positions" value={String(data.groups.length)} />
            <StatsCard
              label="Concentration (HHI)"
              value={data.index.toFixed(3)}
              subValue={`like ${effectiveHoldings(data.index).toFixed(1)} equal positions`}
            />
            <StatsCard
              label="Largest position"
              value={largest ? fmtPct(weight(largest.valueDisplay)) : "—"}
              subValue={largest?.symbol}
            />
            <StatsCard label="Top 5" value={fmtPct(top5)} />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mb-6">
            <div className={card}>
              <h3 className={subTitle}>Largest positions</h3>
              <div className="overflow-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-white/10">
                      <th className={th}>Symbol</th>
                      <th className={th}>Class</th>
                      <th className={th}>Sector</th>
                      <th className={`${th} text-right`}>Value</th>
                      <th className={`${th} text-right`}>Weight</th>
                      <th className={`${th} text-right`}>Cumulative</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top.map((g) => (
                      <tr key={g.symbol} className={rowClass}>
                        <td className={td}>
                          <div className="text-white font-medium">
                            {g.symbol}
                          </div>
                          <div className="text-xs text-muted">{g.name}</div>
                        </td>
                        <td className={`${td} text-muted`}>{g.assetClass}</td>
                        <td className={`${td} text-muted`}>{g.sector}</td>
                        <td className={`${td} text-right text-white`}>
                          {fmt(g.valueDisplay)}
                        </td>
                        <td className={`${td} text-right text-white`}>
                          {fmtPct(g.weight)}
                        </td>
                        <td className={`${td} text-right text-muted`}>
                          {fmtPct(g.cumulative)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <ExposureCard
              title="By country (securities)"
              rows={data.countries}
              fmt={fmt}
            />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <ExposureCard
              title="By sector (securities)"
              rows={data.sectors}
              fmt={fmt}
            />
            <ExposureCard
              title="By industry (securities)"
              rows={data.industries}
              fmt={fmt}
            />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <ExposureCard
              title="By currency (incl. cash)"
              rows={data.currencies}
              fmt={fmt}
              label={(k) => currencyLabel(k as CurrencySymbol)}
              note="The currency a holding trades in, not the currencies its business earns in."
            />
            <ExposureCard
              title="By account (incl. cash)"
              rows={data.accounts}
              fmt={fmt}
            />
          </div>
        </>
      )}
    </section>
  );
}

function ExposureCard({
  title,
  rows,
  fmt,
  label = (k) => k,
  note,
}: {
  title: string;
  rows: ExposureRow[];
  fmt: (n: number) => string;
  label?: (key: string) => string;
  note?: string;
}) {
  return (
    <div className={card}>
      <h3 className={subTitle}>{title}</h3>
      {rows.length === 0 ? (
        <div className={emptyState}>No data available</div>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.key} className="text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-white">{label(r.key)}</span>
                <span className="text-muted tabular-nums">
                  {fmt(r.value)} · {fmtPct(r.weight)}
                </span>
              </div>
              <div className="mt-1 h-1.5 rounded bg-white/5" aria-hidden="true">
                <div
                  className="h-1.5 rounded bg-blue-500/70"
                  style={{ width: `${Math.max(0, Math.min(100, r.weight))}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="text-xs text-muted mt-3">{note}</p>}
    </div>
  );
}
