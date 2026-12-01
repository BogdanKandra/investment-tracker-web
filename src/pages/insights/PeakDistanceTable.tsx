import { useMemo } from "react";
import SortableTh from "../../components/common/SortableTh";
import { useTableSort } from "../../hooks/useTableSort";
import { useYearPeaks } from "../../hooks/useYearPeaks";
import { groupBySymbol, type Position } from "../../data/insights/positions";
import {
  ACCUMULATE_MIN_DISTANCE_PCT,
  peakDistances,
  type PeakRow,
} from "../../data/insights/peakDistance";
import { formatCurrency } from "../../utils/currency";
import { formatDateStr } from "../../utils/dates";
import {
  card,
  emptyState,
  fmtPct,
  rowClass,
  td,
  th,
  warningBox,
} from "./shared";

type PeakSortKey = "symbol" | "class" | "weight" | "distance";

/** "2026-03-04" (a daily bar's date) as "04 Mar 2026". */
function formatIsoDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? formatDateStr(`${m[3]}-${m[2]}-${m[1]}`) : iso;
}

/** Missing distances sort below every real one, whichever the direction. */
const byDistance = (a: PeakRow, b: PeakRow) =>
  (a.distancePct ?? -1) - (b.distancePct ?? -1);

/**
 * Current holdings ranked by how far their price is below the 52-week peak
 * (the highest daily high of the last year), furthest first.
 */
export default function PeakDistanceTable({
  positions,
  classesBelowTarget,
}: {
  positions: readonly Position[];
  classesBelowTarget: ReadonlySet<string>;
}) {
  const groups = useMemo(() => groupBySymbol(positions), [positions]);
  const symbols = useMemo(() => groups.map((g) => g.symbol), [groups]);
  const { peaks, loading, missing } = useYearPeaks(symbols, true);
  const rows = useMemo(
    () => peakDistances(groups, peaks, classesBelowTarget),
    [groups, peaks, classesBelowTarget]
  );

  const comparators = useMemo(
    () => ({
      symbol: (a: PeakRow, b: PeakRow) => a.symbol.localeCompare(b.symbol),
      class: (a: PeakRow, b: PeakRow) =>
        a.assetClass.localeCompare(b.assetClass),
      weight: (a: PeakRow, b: PeakRow) => a.weight - b.weight,
      distance: byDistance,
    }),
    []
  );
  const sort = useTableSort<PeakRow, PeakSortKey>(
    rows,
    comparators,
    "distance"
  );
  const maxDistance = Math.max(1, ...rows.map((r) => r.distancePct ?? 0));
  const allMissing =
    !loading && symbols.length > 0 && missing.length === symbols.length;

  return (
    <div className={card}>
      <p className="text-sm text-muted mb-4">
        How far each holding trades below its highest price of the last 52 weeks
        (daily highs), in its own currency. Holdings at least{" "}
        {ACCUMULATE_MIN_DISTANCE_PCT}% below their peak whose class is below
        target are marked as candidates to accumulate.
      </p>
      {loading && (
        <p role="status" className="text-xs text-muted mb-3">
          Loading price history…
        </p>
      )}
      {allMissing ? (
        <div role="status" className={warningBox}>
          No price history could be loaded. This needs the dev or preview server
          (npm run dev), which forwards requests to Yahoo Finance.
        </div>
      ) : (
        <>
          {missing.length > 0 && (
            <div role="status" className={`${warningBox} mb-3`}>
              No price history for {missing.join(", ")}.
            </div>
          )}
          {rows.length === 0 ? (
            <div className={emptyState}>No current holdings.</div>
          ) : (
            <div className="overflow-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-white/10">
                    <SortableTh sort={sort} sortKey="symbol" className={th}>
                      Symbol
                    </SortableTh>
                    <SortableTh sort={sort} sortKey="class" className={th}>
                      Class
                    </SortableTh>
                    <SortableTh
                      sort={sort}
                      sortKey="weight"
                      className={`${th} text-right`}
                    >
                      Weight
                    </SortableTh>
                    <th className={`${th} text-right`}>Price</th>
                    <th className={`${th} text-right`}>52w peak</th>
                    <th className={th}>Peak date</th>
                    <SortableTh
                      sort={sort}
                      sortKey="distance"
                      className={`${th} min-w-48`}
                    >
                      Below peak
                    </SortableTh>
                    <th className={th}>Signal</th>
                  </tr>
                </thead>
                <tbody>
                  {sort.sorted.map((r) => (
                    <tr key={r.symbol} className={rowClass}>
                      <td className={td}>
                        <div className="text-white font-medium">{r.symbol}</div>
                        <div className="text-xs text-muted">{r.name}</div>
                      </td>
                      <td className={`${td} text-muted`}>{r.assetClass}</td>
                      <td className={`${td} text-right text-white`}>
                        {fmtPct(r.weight)}
                      </td>
                      <td className={`${td} text-right text-white`}>
                        {r.price !== null
                          ? formatCurrency(r.price, r.currency)
                          : "—"}
                      </td>
                      <td className={`${td} text-right text-muted`}>
                        {r.peak !== null
                          ? formatCurrency(r.peak, r.currency)
                          : "—"}
                      </td>
                      <td className={`${td} text-muted`}>
                        {r.peakDate ? formatIsoDate(r.peakDate) : "—"}
                      </td>
                      <td className={td}>
                        {r.distancePct === null ? (
                          <span className="text-xs text-muted">{r.reason}</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <div
                              className="h-2 flex-1 rounded bg-white/5"
                              aria-hidden="true"
                            >
                              <div
                                className="h-2 rounded bg-loss/70"
                                style={{
                                  width: `${(r.distancePct / maxDistance) * 100}%`,
                                }}
                              />
                            </div>
                            <span className="text-white tabular-nums w-16 text-right">
                              {r.atPeak
                                ? "At peak"
                                : `−${fmtPct(r.distancePct)}`}
                            </span>
                            <span className="text-xs text-muted tabular-nums w-20 text-right">
                              {r.distanceAbs! > 0
                                ? formatCurrency(-r.distanceAbs!, r.currency)
                                : ""}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className={td}>
                        {r.accumulate && (
                          <span className="inline-block rounded bg-blue-500/15 px-2 py-0.5 text-xs text-blue-300">
                            Accumulate candidate
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
