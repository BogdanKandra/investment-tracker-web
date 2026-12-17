import type { CurrencySymbol, InvestmentPlan } from "../types";

/** Investment plan settings with every field filled in. */
export type ResolvedInvestmentPlan = Required<InvestmentPlan>;

export const DEFAULT_INVESTMENT_PLAN: Omit<
  ResolvedInvestmentPlan,
  "contribution_currency"
> = {
  monthly_contribution: 0,
  drift_threshold_pp: 5,
  position_limit_pct: 10,
  currency_limit_pct: 70,
  default_mode: "contribute",
};

/**
 * Upper bounds of the numeric settings (all have 0 as lower bound). A
 * contribution has no upper bound.
 */
export const PLAN_LIMITS = {
  drift_threshold_pp: 100,
  position_limit_pct: 100,
  currency_limit_pct: 100,
} as const;

/** The plan from the file, with defaults for missing fields. */
export function resolveInvestmentPlan(
  plan: InvestmentPlan | undefined,
  fallbackCurrency: CurrencySymbol
): ResolvedInvestmentPlan {
  return {
    ...DEFAULT_INVESTMENT_PLAN,
    contribution_currency: fallbackCurrency,
    ...stripUndefined(plan ?? {}),
  };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined)
  ) as Partial<T>;
}

/** Targets may be off by this much from 100% (rounding in hand edits). */
export const TARGET_SUM_TOLERANCE = 0.01;

export function targetsSum(targets: Record<string, number>): number {
  return Object.values(targets).reduce((s, v) => s + v, 0);
}

export function targetsAddUp(targets: Record<string, number>): boolean {
  return Math.abs(targetsSum(targets) - 100) <= TARGET_SUM_TOLERANCE;
}
