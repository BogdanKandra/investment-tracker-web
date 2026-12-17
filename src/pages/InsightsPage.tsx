import { useCallback, useMemo, useState } from "react";
import { usePortfolio } from "../context/usePortfolio";
import AccountSelect from "../components/common/AccountSelect";
import CurrencySelect from "../components/common/CurrencySelect";
import PriceStatusNotice from "../components/common/PriceStatusNotice";
import { useCurrentPrices } from "../hooks/useCurrentPrices";
import { convertCurrency } from "../utils/currency";
import type { CurrencySymbol, RebalanceMode } from "../types";
import { resolveInvestmentPlan } from "../data/investmentPlan";
import { buildPositions, cashRows } from "../data/insights/positions";
import PlanSettings from "./insights/PlanSettings";
import RebalancePlanSection from "./insights/RebalancePlanSection";
import ConcentrationSection from "./insights/ConcentrationSection";
import TaxTimingSection from "./insights/TaxTimingSection";
import ReturnsSection from "./insights/ReturnsSection";
import DividendOutlookSection from "./insights/DividendOutlookSection";

const SECTIONS = [
  { id: "plan", label: "Investment plan" },
  { id: "concentration", label: "Concentration" },
  { id: "tax-timing", label: "Sell timing" },
  { id: "returns", label: "Returns" },
  { id: "dividends", label: "Dividend outlook" },
];

/**
 * Insights page: an investment plan toward the target allocation, and
 * analyses of concentration, sell timing, returns and dividend income.
 * Holds what the sections share (live prices, positions, the plan settings
 * being edited); each section in ./insights computes the rest.
 */
export default function InsightsPage() {
  const {
    portfolio,
    filteredAccounts,
    currentHoldings,
    formerHoldings,
    displayCurrency,
    rates,
    selectedAccount,
  } = usePortfolio();
  const today = useMemo(() => new Date(), []);

  const symbols = useMemo(
    () => currentHoldings.map((h) => h.symbol),
    [currentHoldings]
  );
  const priceState = useCurrentPrices(symbols);
  const { prices } = priceState;

  const toDisplay = useCallback(
    (amount: number, currency: CurrencySymbol) =>
      convertCurrency(amount, currency, displayCurrency, rates),
    [displayCurrency, rates]
  );
  const positions = useMemo(
    () => buildPositions(filteredAccounts, prices, toDisplay),
    [filteredAccounts, prices, toDisplay]
  );
  const cash = useMemo(
    () => cashRows(filteredAccounts, toDisplay),
    [filteredAccounts, toDisplay]
  );
  const totalCash = cash.reduce((s, c) => s + c.cashDisplay, 0);

  // Settings being edited: they drive the page right away and are saved to
  // the file only on request.
  const saved = useMemo(
    () => resolveInvestmentPlan(portfolio.investment_plan, displayCurrency),
    [portfolio.investment_plan, displayCurrency]
  );
  const savedTargets = portfolio.target_asset_class_distribution;
  const [draftEdit, setDraft] = useState<typeof saved | null>(null);
  const [targetsEdit, setTargets] = useState<Record<string, number> | null>(
    null
  );
  const draft = draftEdit ?? saved;
  const targets = targetsEdit ?? savedTargets;
  const dirty = draftEdit !== null || targetsEdit !== null;
  const reset = () => {
    setDraft(null);
    setTargets(null);
  };
  const setMode = (mode: RebalanceMode) =>
    setDraft({ ...draft, default_mode: mode });

  const contribution = toDisplay(
    Number.isFinite(draft.monthly_contribution)
      ? draft.monthly_contribution
      : 0,
    draft.contribution_currency
  );

  return (
    <div>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <h1 className="text-2xl font-bold text-white">Insights</h1>
        <div className="flex items-center gap-3">
          <AccountSelect />
          <CurrencySelect />
        </div>
      </div>

      <nav aria-label="Sections" className="flex flex-wrap gap-2 mb-6">
        {SECTIONS.map((s) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            className="px-3 py-1.5 text-xs rounded-lg bg-white/5 text-muted hover:text-white"
          >
            {s.label}
          </a>
        ))}
      </nav>

      <PriceStatusNotice {...priceState} />
      {selectedAccount && (
        <p role="note" className="text-xs text-muted mb-4">
          Targets apply to the whole portfolio; this plan rebalances{" "}
          {selectedAccount} on its own, with its holdings and cash only.
        </p>
      )}

      <PlanSettings
        draft={draft}
        onDraftChange={setDraft}
        targets={targets}
        onTargetsChange={setTargets}
        onReset={reset}
        onPlanSaved={() => setDraft(null)}
        onTargetsSaved={() => setTargets(null)}
        dirty={dirty}
      />
      <RebalancePlanSection
        positions={positions}
        cash={totalCash}
        targets={targets}
        contribution={contribution}
        driftThresholdPp={draft.drift_threshold_pp}
        mode={draft.default_mode}
        onModeChange={setMode}
        today={today}
        rates={rates}
        toDisplay={toDisplay}
        displayCurrency={displayCurrency}
        watchlist={portfolio.watchlist}
      />
      <ConcentrationSection
        positions={positions}
        cash={cash}
        positionLimitPct={draft.position_limit_pct}
        currencyLimitPct={draft.currency_limit_pct}
        displayCurrency={displayCurrency}
      />
      <TaxTimingSection
        positions={positions}
        today={today}
        toDisplay={toDisplay}
        displayCurrency={displayCurrency}
      />
      <ReturnsSection
        currentHoldings={currentHoldings}
        formerHoldings={formerHoldings}
        prices={prices}
        today={today}
        toDisplay={toDisplay}
        displayCurrency={displayCurrency}
      />
      <DividendOutlookSection
        portfolio={portfolio}
        accounts={filteredAccounts}
        positions={positions}
        today={today}
        toDisplay={toDisplay}
        displayCurrency={displayCurrency}
      />
    </div>
  );
}
