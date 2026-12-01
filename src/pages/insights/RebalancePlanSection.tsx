import { useId, useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import StatsCard from "../../components/common/StatsCard";
import SortableTh from "../../components/common/SortableTh";
import TaxYearNotice from "../../components/common/TaxYearNotice";
import { tooltipStyle } from "../../components/charts/chartStyles";
import { useTableSort } from "../../hooks/useTableSort";
import { CASH_CLASS } from "../../data/assetClass";
import { getTaxYear } from "../../data/taxYears";
import {
  planRebalance,
  type ClassRow,
  type RebalancePlan,
  type Trade,
} from "../../data/insights/rebalance";
import type { Position, ToDisplay } from "../../data/insights/positions";
import type {
  CurrencySymbol,
  ExchangeRates,
  RebalanceMode,
  WatchlistItem,
} from "../../types";
import { formatCurrency } from "../../utils/currency";
import { formatDate } from "../../utils/dates";
import { formatShares } from "../../utils/numbers";
import { fmtRon } from "../taxes/shared";
import PeakDistanceTable from "./PeakDistanceTable";
import {
  card,
  emptyState,
  fmtPct,
  fmtPp,
  fmtRate,
  rowClass,
  sectionTitle,
  subTitle,
  td,
  th,
  warningBox,
} from "./shared";

interface RebalancePlanSectionProps {
  positions: readonly Position[];
  cash: number;
  targets: Record<string, number>;
  contribution: number;
  driftThresholdPp: number;
  mode: RebalanceMode;
  onModeChange: (mode: RebalanceMode) => void;
  today: Date;
  rates: ExchangeRates;
  toDisplay: ToDisplay;
  displayCurrency: CurrencySymbol;
  watchlist: readonly WatchlistItem[];
}

const MODES: { mode: RebalanceMode; label: string }[] = [
  { mode: "contribute", label: "Contribute only" },
  { mode: "rebalance", label: "Full rebalance" },
  { mode: "peak", label: "Distance from peak" },
];

const UNDER_COLOR = "#3b82f6";
const OVER_COLOR = "#f59e0b";
const IN_BAND_COLOR = "#4b5563";

/**
 * The investment plan: what to buy (and, in full rebalance mode, sell) to
 * move toward the target allocation, or the holdings ranked by distance
 * from their 52-week peak.
 */
export default function RebalancePlanSection(props: RebalancePlanSectionProps) {
  const {
    positions,
    cash,
    targets,
    contribution,
    driftThresholdPp,
    mode,
    onModeChange,
    today,
    rates,
    toDisplay,
    displayCurrency,
    watchlist,
  } = props;
  const titleId = useId();

  const plan = useMemo(
    () =>
      planRebalance({
        positions,
        cash,
        targets,
        contribution: Number.isFinite(contribution) ? contribution : 0,
        mode: mode === "rebalance" ? "rebalance" : "contribute",
        driftThresholdPp: Number.isFinite(driftThresholdPp)
          ? driftThresholdPp
          : 0,
        today,
        rates,
        toDisplay,
        watchlist,
      }),
    [
      positions,
      cash,
      targets,
      contribution,
      mode,
      driftThresholdPp,
      today,
      rates,
      toDisplay,
      watchlist,
    ]
  );

  const classesBelowTarget = useMemo(
    () =>
      new Set(
        plan.classes
          .filter((c) => c.assetClass !== CASH_CLASS && c.driftPp < 0)
          .map((c) => c.assetClass)
      ),
    [plan.classes]
  );

  const fmt = (n: number) => formatCurrency(n, displayCurrency);

  return (
    <section id="plan" aria-labelledby={titleId} className="mb-10 scroll-mt-4">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <h2 id={titleId} className={sectionTitle}>
          Investment plan
        </h2>
        <div
          role="group"
          aria-label="Plan mode"
          className="inline-flex rounded-lg bg-white/5 p-1"
        >
          {MODES.map((m) => (
            <button
              key={m.mode}
              type="button"
              aria-pressed={mode === m.mode}
              onClick={() => onModeChange(m.mode)}
              className={`px-3 py-1.5 text-xs rounded-md font-medium ${
                mode === m.mode
                  ? "bg-blue-600 text-white"
                  : "text-muted hover:text-white"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {mode === "peak" ? (
        <PeakDistanceTable
          positions={positions}
          classesBelowTarget={classesBelowTarget}
        />
      ) : (
        <PlanView
          plan={plan}
          mode={mode}
          contribution={contribution}
          driftThresholdPp={driftThresholdPp}
          today={today}
          fmt={fmt}
        />
      )}
    </section>
  );
}

function PlanView({
  plan,
  mode,
  contribution,
  driftThresholdPp,
  today,
  fmt,
}: {
  plan: RebalancePlan;
  mode: RebalanceMode;
  contribution: number;
  driftThresholdPp: number;
  today: Date;
  fmt: (n: number) => string;
}) {
  const year = today.getFullYear();
  const sells = plan.trades.filter((t) => t.side === "sell");
  const rates = getTaxYear(year).rates.gainsAtSource;

  return (
    <>
      <p className="text-sm text-muted mb-4">
        {mode === "rebalance"
          ? "Buys and sells that bring every class back to its target. "
          : "Where to put new money (and cash beyond its target) without selling anything. "}
        Classes more than {+(driftThresholdPp || 0).toFixed(2)} pp from target
        get money first; within a class each holding aims for an equal share.
      </p>

      {plan.warnings.length > 0 && (
        <div role="status" className={`${warningBox} mb-4 space-y-1`}>
          {plan.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
        <StatsCard
          label="Contribution"
          value={fmt(Number.isFinite(contribution) ? contribution : 0)}
        />
        <StatsCard label="Buys" value={fmt(plan.totals.buys)} />
        <StatsCard label="Sells" value={fmt(plan.totals.sells)} />
        <StatsCard
          label="Est. tax on sells"
          value={fmt(plan.totals.taxDisplay)}
          subValue={fmtRon(plan.totals.taxRon)}
        />
        <StatsCard
          label="Cash after"
          value={fmt(plan.totals.cashAfter)}
          subValue={`now ${fmt(plan.totals.cashBefore)}`}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mb-6">
        <ClassTable rows={plan.classes} fmt={fmt} />
        <DriftChart rows={plan.classes} threshold={driftThresholdPp} />
      </div>

      <TradesTable trades={plan.trades} fmt={fmt} />

      {sells.length > 0 && (
        <div className="mt-4">
          <TaxYearNotice
            year={year}
            currencies={new Set(sells.map((t) => t.currency!))}
          />
          <p className="text-xs text-muted">
            Tax is estimated as on the Taxes page: the rate withheld at source
            for the holding period of the oldest shares held (
            {fmtRate(rates.underOneYear)} under a year,{" "}
            {fmtRate(rates.overOneYear)} over), on the gain at average cost. A
            loss owes nothing but does not offset other gains. Crypto may be
            taxed differently.
          </p>
        </div>
      )}
    </>
  );
}

function classAction(r: ClassRow, fmt: (n: number) => string) {
  if (r.assetClass === CASH_CLASS) {
    const parts: string[] = [];
    if (r.sell > 0.005) parts.push(`Invest ${fmt(r.sell)}`);
    if (r.buy > 0.005) parts.push(`Keep ${fmt(r.buy)}`);
    return parts.length ? (
      <span className="text-white">{parts.join(", ")}</span>
    ) : (
      <span className="text-muted">—</span>
    );
  }
  if (r.buy > 0.005) return <span className="text-gain">Buy {fmt(r.buy)}</span>;
  if (r.sell > 0.005)
    return <span className="text-loss">Sell {fmt(r.sell)}</span>;
  return <span className="text-muted">—</span>;
}

function ClassTable({
  rows,
  fmt,
}: {
  rows: ClassRow[];
  fmt: (n: number) => string;
}) {
  return (
    <div className={card}>
      <h3 className={subTitle}>By asset class</h3>
      <div className="overflow-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-white/10">
              <th className={th}>Class</th>
              <th className={`${th} text-right`}>Target</th>
              <th className={`${th} text-right`}>Now</th>
              <th className={`${th} text-right`}>Drift</th>
              <th className={th}>Action</th>
              <th className={`${th} text-right`}>After</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.assetClass} className={rowClass}>
                <td className={`${td} text-white`}>{r.assetClass}</td>
                <td className={`${td} text-right text-muted`}>
                  {fmtPct(r.targetPct)}
                </td>
                <td className={`${td} text-right text-white`}>
                  {fmtPct(r.currentPct)}
                  <div className="text-xs text-muted">
                    {fmt(r.currentValue)}
                  </div>
                </td>
                <td className={`${td} text-right`}>
                  <span className="text-white">{fmtPp(r.driftPp)}</span>
                  {r.outOfBand && (
                    <div className="text-xs text-amber-300">Out of band</div>
                  )}
                </td>
                <td className={td}>{classAction(r, fmt)}</td>
                <td className={`${td} text-right text-white`}>
                  {fmtPct(r.pctAfter)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DriftChart({
  rows,
  threshold,
}: {
  rows: ClassRow[];
  threshold: number;
}) {
  const band = Number.isFinite(threshold) ? threshold : 0;
  const data = rows.map((r) => ({
    name: r.assetClass,
    drift: +r.driftPp.toFixed(2),
    color: !r.outOfBand
      ? IN_BAND_COLOR
      : r.driftPp < 0
        ? UNDER_COLOR
        : OVER_COLOR,
  }));
  return (
    <div className={card}>
      <h3 className={subTitle}>Drift from target (pp)</h3>
      {data.length === 0 ? (
        <div className={emptyState}>No data available</div>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data} margin={{ left: -10, right: 10 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgba(255,255,255,0.05)"
                vertical={false}
              />
              <XAxis
                dataKey="name"
                tick={{ fill: "#9ca3af", fontSize: 11 }}
                stroke="rgba(255,255,255,0.1)"
                interval={0}
              />
              <YAxis
                tick={{ fill: "#9ca3af", fontSize: 11 }}
                stroke="rgba(255,255,255,0.1)"
                tickFormatter={(v: number) => `${v}`}
              />
              <Tooltip
                {...tooltipStyle}
                cursor={{ fill: "rgba(255,255,255,0.04)" }}
                formatter={(v: number) => [fmtPp(v), "Drift"]}
              />
              <ReferenceLine y={0} stroke="rgba(255,255,255,0.25)" />
              {band > 0 && (
                <ReferenceLine
                  y={band}
                  stroke="rgba(255,255,255,0.2)"
                  strokeDasharray="4 4"
                />
              )}
              {band > 0 && (
                <ReferenceLine
                  y={-band}
                  stroke="rgba(255,255,255,0.2)"
                  strokeDasharray="4 4"
                />
              )}
              <Bar dataKey="drift" maxBarSize={36}>
                {data.map((d) => (
                  <Cell key={d.name} fill={d.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <p className="text-xs text-muted mt-2">
            Dashed lines mark the ±{+band.toFixed(2)} pp band; bars outside it
            are coloured (blue below target, amber above).
          </p>
        </>
      )}
    </div>
  );
}

type TradeSortKey = "side" | "symbol" | "class" | "amount" | "tax";

function tradeNote(t: Trade): string {
  const parts: string[] = [];
  if (t.symbol === null) {
    parts.push(
      t.suggestions?.length
        ? `From your watchlist: ${t.suggestions.join(", ")}`
        : "Nothing in this class on your watchlist either"
    );
  }
  if (t.symbol !== null && !t.priceIsLive) {
    parts.push("No live price: sized at average cost");
  }
  if (t.tax) {
    if (t.tax.holdingPeriod === "overOneYear") parts.push("Held over a year");
    if (t.tax.crossesOneYearOn) {
      parts.push(`Over a year from ${formatDate(t.tax.crossesOneYearOn)}`);
    }
    if (t.tax.gainIsEstimate) parts.push("gain unknown");
  }
  return parts.join(" · ");
}

function TradesTable({
  trades,
  fmt,
}: {
  trades: Trade[];
  fmt: (n: number) => string;
}) {
  const comparators = useMemo(
    () => ({
      side: (a: Trade, b: Trade) => a.side.localeCompare(b.side),
      symbol: (a: Trade, b: Trade) =>
        (a.symbol ?? "").localeCompare(b.symbol ?? ""),
      class: (a: Trade, b: Trade) => a.assetClass.localeCompare(b.assetClass),
      amount: (a: Trade, b: Trade) => a.amountDisplay - b.amountDisplay,
      tax: (a: Trade, b: Trade) =>
        (a.tax?.taxDisplay ?? 0) - (b.tax?.taxDisplay ?? 0),
    }),
    []
  );
  const sort = useTableSort<Trade, TradeSortKey>(trades, comparators, "amount");

  return (
    <div className={card}>
      <h3 className={subTitle}>Trades</h3>
      {trades.length === 0 ? (
        <div className={emptyState}>
          Nothing to do: every class is on target or within its band.
        </div>
      ) : (
        <div className="overflow-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-white/10">
                <SortableTh sort={sort} sortKey="side" className={th}>
                  Action
                </SortableTh>
                <SortableTh sort={sort} sortKey="symbol" className={th}>
                  Symbol
                </SortableTh>
                <SortableTh sort={sort} sortKey="class" className={th}>
                  Class
                </SortableTh>
                <th className={th}>Account</th>
                <SortableTh
                  sort={sort}
                  sortKey="amount"
                  className={`${th} text-right`}
                >
                  Amount
                </SortableTh>
                <th className={`${th} text-right`}>≈ Shares</th>
                <th className={`${th} text-right`}>Price</th>
                <SortableTh
                  sort={sort}
                  sortKey="tax"
                  className={`${th} text-right`}
                >
                  Est. tax
                </SortableTh>
                <th className={th}>Note</th>
              </tr>
            </thead>
            <tbody>
              {sort.sorted.map((t, i) => (
                <tr
                  key={`${t.side}-${t.symbol ?? t.assetClass}-${t.account}-${i}`}
                  className={rowClass}
                >
                  <td
                    className={`${td} font-medium ${t.side === "buy" ? "text-gain" : "text-loss"}`}
                  >
                    {t.side === "buy" ? "Buy" : "Sell"}
                  </td>
                  <td className={td}>
                    <div className="text-white font-medium">
                      {t.symbol ?? "—"}
                    </div>
                    <div className="text-xs text-muted">{t.name}</div>
                  </td>
                  <td className={`${td} text-muted`}>{t.assetClass}</td>
                  <td className={`${td} text-muted`}>{t.account ?? "—"}</td>
                  <td className={`${td} text-right text-white`}>
                    {fmt(t.amountDisplay)}
                    {t.currency && t.amountNative !== null && (
                      <div className="text-xs text-muted">
                        {formatCurrency(t.amountNative, t.currency)}
                      </div>
                    )}
                  </td>
                  <td className={`${td} text-right text-white`}>
                    {t.shares !== null
                      ? formatShares(+t.shares.toFixed(4))
                      : "—"}
                  </td>
                  <td className={`${td} text-right text-muted`}>
                    {t.price !== null && t.currency
                      ? formatCurrency(t.price, t.currency)
                      : "—"}
                  </td>
                  <td className={`${td} text-right`}>
                    {t.tax ? (
                      <>
                        <span className="text-white">
                          {fmt(t.tax.taxDisplay)}
                        </span>
                        {t.tax.rate !== null && (
                          <div className="text-xs text-muted">
                            {fmtRate(t.tax.rate)}
                            {t.tax.isFallback && "*"}
                          </div>
                        )}
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className={`${td} text-xs text-muted`}>{tradeNote(t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
