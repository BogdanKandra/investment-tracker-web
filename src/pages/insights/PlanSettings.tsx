import { useId, useState } from "react";
import { usePortfolio } from "../../context/usePortfolio";
import { useSaveStatus } from "../manage/useSaveStatus";
import SaveStatusMessage from "../../components/common/SaveStatusMessage";
import { ASSET_CLASSES } from "../../data/assetClass";
import {
  setInvestmentPlan,
  setTargetDistribution,
} from "../../data/portfolioEdits";
import {
  targetsAddUp,
  targetsSum,
  type ResolvedInvestmentPlan,
} from "../../data/investmentPlan";
import { CURRENCY_SYMBOLS, type CurrencySymbol } from "../../types";
import { currencyLabel } from "../../utils/currency";
import { card, inputClass, sectionTitle } from "./shared";

interface PlanSettingsProps {
  draft: ResolvedInvestmentPlan;
  onDraftChange: (plan: ResolvedInvestmentPlan) => void;
  targets: Record<string, number>;
  onTargetsChange: (targets: Record<string, number>) => void;
  /** Discards unsaved changes (back to what the file has). */
  onReset: () => void;
  /** Called once the settings, or the targets, are saved. */
  onPlanSaved: () => void;
  onTargetsSaved: () => void;
  dirty: boolean;
}

/** An empty number field gives NaN; the plan treats it as 0, saving rejects it. */
function parseNumber(value: string): number {
  return value.trim() === "" ? NaN : Number(value);
}

const showNumber = (n: number) => (Number.isFinite(n) ? n : "");

const knownClasses: readonly string[] = ASSET_CLASSES;

/**
 * Settings of the investment plan and the target allocation. Changes apply
 * to the page right away (to try things out) and are written to the file
 * only with Save, when the dev server can save.
 */
export default function PlanSettings({
  draft,
  onDraftChange,
  targets,
  onTargetsChange,
  onReset,
  onPlanSaved,
  onTargetsSaved,
  dirty,
}: PlanSettingsProps) {
  const { editing } = usePortfolio();
  const { status, run } = useSaveStatus();
  const busy = status.kind === "saving";
  const [showTargets, setShowTargets] = useState(false);
  const id = useId();
  const fieldId = (name: string) => `${id}-${name}`;

  const set = <K extends keyof ResolvedInvestmentPlan>(
    key: K,
    value: ResolvedInvestmentPlan[K]
  ) => onDraftChange({ ...draft, [key]: value });

  const classes = [
    ...knownClasses,
    ...Object.keys(targets).filter((c) => !knownClasses.includes(c)),
  ];
  const sum = targetsSum(
    Object.fromEntries(
      Object.entries(targets).map(([k, v]) => [k, Number.isFinite(v) ? v : 0])
    )
  );
  const targetsValid =
    Object.values(targets).every((v) => Number.isFinite(v) && v >= 0) &&
    targetsAddUp(targets);

  const numberField = (
    key:
      | "monthly_contribution"
      | "drift_threshold_pp"
      | "position_limit_pct"
      | "currency_limit_pct",
    label: string,
    hint: string
  ) => (
    <div>
      <label htmlFor={fieldId(key)} className="block text-xs text-muted mb-1">
        {label}
      </label>
      <input
        id={fieldId(key)}
        type="number"
        min={0}
        step="any"
        className={inputClass}
        value={showNumber(draft[key])}
        onChange={(e) => set(key, parseNumber(e.target.value))}
      />
      <p className="text-xs text-muted mt-1">{hint}</p>
    </div>
  );

  return (
    <section
      id="plan-settings"
      aria-labelledby={fieldId("title")}
      className={`${card} mb-8`}
    >
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <h2 id={fieldId("title")} className={sectionTitle}>
          Plan settings
        </h2>
        {dirty && (
          <button
            type="button"
            onClick={onReset}
            className="px-3 py-1.5 text-xs rounded-lg bg-white/5 text-muted hover:text-white"
          >
            Discard changes
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {numberField(
          "monthly_contribution",
          "Contribution",
          "New money to invest (e.g. each month)."
        )}
        <div>
          <label
            htmlFor={fieldId("currency")}
            className="block text-xs text-muted mb-1"
          >
            Contribution currency
          </label>
          <select
            id={fieldId("currency")}
            className={inputClass}
            value={draft.contribution_currency}
            onChange={(e) =>
              set("contribution_currency", e.target.value as CurrencySymbol)
            }
          >
            {CURRENCY_SYMBOLS.map((c) => (
              <option key={c} value={c}>
                {currencyLabel(c)}
              </option>
            ))}
          </select>
        </div>
        {numberField(
          "drift_threshold_pp",
          "Drift band (pp)",
          "Classes further than this from target go first."
        )}
        {numberField(
          "position_limit_pct",
          "Position limit (%)",
          "Warn above this share (ETFs excepted)."
        )}
        {numberField(
          "currency_limit_pct",
          "Currency limit (%)",
          "Warn when one currency is above this share."
        )}
      </div>

      <div className="mt-5">
        <button
          type="button"
          aria-expanded={showTargets}
          onClick={() => setShowTargets((v) => !v)}
          className="text-sm text-blue-400 hover:text-blue-300"
        >
          {showTargets ? "Hide" : "Edit"} target allocation
        </button>
        {showTargets && (
          <fieldset className="mt-3">
            <legend className="sr-only">Target allocation</legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              {classes.map((c) => (
                <div key={c}>
                  <label
                    htmlFor={fieldId(`target-${c}`)}
                    className="block text-xs text-muted mb-1"
                  >
                    {c} (%)
                  </label>
                  <input
                    id={fieldId(`target-${c}`)}
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    className={inputClass}
                    value={showNumber(targets[c] ?? 0)}
                    onChange={(e) =>
                      onTargetsChange({
                        ...targets,
                        [c]: parseNumber(e.target.value),
                      })
                    }
                  />
                  {!knownClasses.includes(c) && (
                    <p className="text-xs text-amber-300 mt-1">
                      No holding is classed as {c}.
                    </p>
                  )}
                </div>
              ))}
            </div>
            <p
              className={`text-xs mt-2 ${targetsValid ? "text-muted" : "text-amber-300"}`}
            >
              Sum: {+sum.toFixed(2)}%
              {!targetsValid && " (targets must add up to 100%)"}
            </p>
            {editing && (
              <button
                type="button"
                disabled={busy || !targetsValid}
                onClick={async () => {
                  const ok = await run(
                    () =>
                      editing.update((p) => setTargetDistribution(p, targets)),
                    "Saved the target allocation."
                  );
                  if (ok) onTargetsSaved();
                }}
                className="mt-3 px-4 py-2 text-sm rounded-lg bg-white/5 text-white hover:bg-white/10 disabled:opacity-50"
              >
                Save targets
              </button>
            )}
          </fieldset>
        )}
      </div>

      {editing ? (
        <div className="mt-5">
          <SaveStatusMessage status={status} className="mb-3" />
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              const ok = await run(
                () => editing.update((p) => setInvestmentPlan(p, draft)),
                "Saved the plan settings."
              );
              if (ok) onPlanSaved();
            }}
            className="px-4 py-2 text-sm rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-500 disabled:opacity-50"
          >
            Save settings
          </button>
        </div>
      ) : (
        <p role="note" className="text-xs text-muted mt-5">
          Changes here apply to this visit only: saving needs the local dev
          server (<code>npm run dev</code>), which writes them to
          data/portfolio.json.
        </p>
      )}
    </section>
  );
}
