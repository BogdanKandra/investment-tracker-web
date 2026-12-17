import { useCallback, useState, useMemo } from "react";
import { usePortfolio } from "../context/usePortfolio";
import AccountSelect from "../components/common/AccountSelect";
import CurrencySelect from "../components/common/CurrencySelect";
import PriceStatusNotice from "../components/common/PriceStatusNotice";
import HoldingsList from "../components/holdings/HoldingsList";
import FormerHoldings from "../components/holdings/FormerHoldings";
import PriceChart from "../components/charts/PriceChart";
import HoldingsPieChart from "../components/charts/HoldingsPieChart";
import DistributionPieChart from "../components/charts/DistributionPieChart";
import SectorSelect from "../components/common/SectorSelect";
import ToggleGroup from "../components/common/ToggleGroup";
import { classificationOf, sortedUnique } from "../data/industry";
import { useCurrentPrices } from "../hooks/useCurrentPrices";
import { convertCurrency } from "../utils/currency";
import type { Holding, TimeRange } from "../types";

type PieView = "holding" | "sector" | "industry";
const PIE_VIEWS: ReadonlyArray<{ value: PieView; label: string }> = [
  { value: "holding", label: "By holding" },
  { value: "sector", label: "By sector" },
  { value: "industry", label: "By industry" },
];

const HOLDINGS_TIME_RANGES: TimeRange[] = [
  "1D",
  "1W",
  "2W",
  "1M",
  "2M",
  "3M",
  "6M",
  "1Y",
  "2Y",
  "3Y",
  "5Y",
  "ALL",
];

export default function HoldingsPage() {
  const {
    filteredAccounts,
    currentHoldings: allCurrent,
    formerHoldings: allFormer,
    displayCurrency,
    rates,
  } = usePortfolio();

  // Sector filter: narrows the lists and the pie.
  const [sector, setSector] = useState<string | undefined>(undefined);
  const [pieView, setPieView] = useState<PieView>("holding");
  const sectors = useMemo(
    () =>
      sortedUnique(
        [...allCurrent, ...allFormer].map((h) => classificationOf(h).sector)
      ),
    [allCurrent, allFormer]
  );
  const activeSector = sector && sectors.includes(sector) ? sector : undefined;
  const inSector = useCallback(
    (h: Holding) =>
      !activeSector || classificationOf(h).sector === activeSector,
    [activeSector]
  );
  const currentHoldings = useMemo(
    () => allCurrent.filter(inSector),
    [allCurrent, inSector]
  );
  const formerHoldings = useMemo(
    () => allFormer.filter(inSector),
    [allFormer, inSector]
  );

  const totalCash = useMemo(
    () =>
      filteredAccounts.reduce(
        (sum, a) =>
          sum + convertCurrency(a.cash, a.currency, displayCurrency, rates),
        0
      ),
    [filteredAccounts, displayCurrency, rates]
  );

  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const allSymbols = useMemo(() => {
    const set = new Set<string>();
    for (const h of allCurrent) set.add(h.symbol);
    for (const h of allFormer) set.add(h.symbol);
    return Array.from(set);
  }, [allCurrent, allFormer]);
  const { prices, loading, missing } = useCurrentPrices(allSymbols);
  // Former holdings have no shares, so a missing price only matters for
  // current ones (they would be valued at cost).
  const missingHeld = useMemo(() => {
    const held = new Set(currentHoldings.map((h) => h.symbol));
    return missing.filter((s) => held.has(s));
  }, [missing, currentHoldings]);

  const selectedHolding = useMemo(() => {
    if (!selectedSymbol) return null;
    return (
      currentHoldings.find((h) => h.symbol === selectedSymbol) ??
      formerHoldings.find((h) => h.symbol === selectedSymbol) ??
      null
    );
  }, [selectedSymbol, currentHoldings, formerHoldings]);

  return (
    <div className="flex flex-col lg:flex-row gap-6 h-full overflow-hidden">
      {/* Left Panel */}
      <div className="lg:w-[55%] shrink-0 overflow-y-auto min-h-0">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-bold text-white">Holdings</h1>
          <div className="flex gap-3 flex-wrap justify-end">
            <SectorSelect
              sectors={sectors}
              value={activeSector}
              onChange={setSector}
            />
            <AccountSelect />
            <CurrencySelect />
          </div>
        </div>

        <PriceStatusNotice loading={loading} missing={missingHeld} />
        <HoldingsList
          holdings={currentHoldings}
          prices={prices}
          displayCurrency={displayCurrency}
          rates={rates}
          selectedSymbol={selectedSymbol}
          onSelect={setSelectedSymbol}
          totalCash={totalCash}
          pricesLoading={loading}
          hideCash={activeSector !== undefined}
        />

        <FormerHoldings
          holdings={formerHoldings}
          displayCurrency={displayCurrency}
          rates={rates}
          selectedSymbol={selectedSymbol}
          onSelect={setSelectedSymbol}
        />
      </div>

      {/* Right Panel */}
      <div className="flex-1 min-w-0 flex flex-col gap-4 overflow-y-auto">
        {selectedHolding ? (
          <div className="bg-card rounded-xl p-5 border border-white/5">
            <PriceChart
              holding={selectedHolding}
              currentPrice={prices.get(selectedHolding.symbol) ?? null}
              timeRanges={HOLDINGS_TIME_RANGES}
            />
          </div>
        ) : (
          <div className="bg-card rounded-xl border border-white/5 min-h-[200px] flex items-center justify-center">
            <div className="text-center text-muted">
              <div className="text-4xl mb-3">📈</div>
              <div className="text-sm">
                Select a holding to view its price chart
              </div>
            </div>
          </div>
        )}

        <div className="bg-card rounded-xl p-5 border border-white/5">
          <div className="flex justify-center mb-3">
            <ToggleGroup
              label="Allocation view"
              options={PIE_VIEWS}
              value={pieView}
              onChange={setPieView}
            />
          </div>
          {pieView === "holding" ? (
            <HoldingsPieChart
              holdings={currentHoldings}
              prices={prices}
              displayCurrency={displayCurrency}
              rates={rates}
            />
          ) : (
            <DistributionPieChart
              slices={currentHoldings.map((h) => ({
                name: classificationOf(h)[pieView],
                value: convertCurrency(
                  h.totalShares * (prices.get(h.symbol) ?? h.averageCost),
                  h.currency,
                  displayCurrency,
                  rates
                ),
              }))}
              displayCurrency={displayCurrency}
              emptyText="No current holdings"
            />
          )}
        </div>
      </div>
    </div>
  );
}
