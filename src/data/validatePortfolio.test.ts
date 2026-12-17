import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  PortfolioValidationError,
  validatePortfolio,
} from "./validatePortfolio";
import {
  account,
  buy,
  dividend,
  interest,
  portfolio,
  sell,
  toRawPortfolio,
} from "../test/fixtures";

type Json = Record<string, unknown>;
type RawPortfolio = {
  accounts: Array<{ currency: unknown; transactions: Json[] }>;
  watchlist: unknown;
};

/** A small valid portfolio in portfolio.json form (single `fee` field). */
function rawSample(): RawPortfolio {
  return toRawPortfolio(
    portfolio([
      account("a", [
        buy("01-01-2024", "AAA", 1, 10, { commission: 0.5 }),
        interest("02-01-2024", 1, { tax: 0.1 }),
      ]),
    ])
  ) as unknown as RawPortfolio;
}

function problemsOf(data: unknown): string[] {
  try {
    validatePortfolio(data);
  } catch (e) {
    if (e instanceof PortfolioValidationError) return e.problems;
    throw e;
  }
  return [];
}

describe("validatePortfolio", () => {
  it("accepts the bundled test portfolio", () => {
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), "data/portfolio_test.json"), "utf8")
    );
    expect(() => validatePortfolio(raw)).not.toThrow();
  });

  it("maps each type's `fee` to commission or taxWithheld", () => {
    const expected = portfolio([
      account("a", [
        buy("01-01-2024", "AAA", 2, 10, { commission: 1 }),
        sell("01-02-2024", "AAA", 1, 12, { tax: 0.2 }),
        dividend("01-03-2024", "AAA", 1, 1, { tax: 0.1 }),
        interest("01-04-2024", 5, { tax: 0.5 }),
      ]),
    ]);
    const raw = toRawPortfolio(expected);
    expect(
      (raw.accounts as Array<{ transactions: Json[] }>)[0]!.transactions.map(
        (t) => t.fee
      )
    ).toEqual([1, 0.2, 0.1, 0.5]);
    expect(validatePortfolio(raw)).toEqual(expected);
  });

  it("does not modify its input", () => {
    const raw = rawSample();
    const copy = structuredClone(raw);
    validatePortfolio(raw);
    expect(raw).toEqual(copy);
  });

  it("rejects a non-object root", () => {
    expect(problemsOf([])).toEqual(["(root): expected an object"]);
    expect(problemsOf(null)).toEqual(["(root): expected an object"]);
  });

  it("reports every problem with its path", () => {
    const p = rawSample();
    p.accounts[0]!.transactions[0]!.price = "10";
    p.accounts[0]!.transactions[0]!.date = "31-02-2024";
    delete p.accounts[0]!.transactions[1]!.amount;
    p.accounts[0]!.currency = "USD";
    p.watchlist = {};

    expect(problemsOf(p)).toEqual([
      "accounts[0].currency: expected one of $, €, RON, DKK",
      "accounts[0].transactions[0].date: expected a date as DD-MM-YYYY",
      "accounts[0].transactions[0].price: expected a number",
      "accounts[0].transactions[1].amount: expected a number",
      "watchlist: expected an array",
    ]);
  });

  it("requires a numeric fee", () => {
    const p = rawSample();
    delete p.accounts[0]!.transactions[0]!.fee;
    expect(problemsOf(p)).toEqual([
      "accounts[0].transactions[0].fee: expected a number",
    ]);
  });

  it("requires a sector and an industry on every Buy", () => {
    const p = rawSample();
    const tx = p.accounts[0]!.transactions[0]!;
    delete tx.sector;
    tx.industry = "  ";
    const hint = "expected a non-empty string (run npm run populate-industries)";
    expect(problemsOf(p)).toEqual([
      `accounts[0].transactions[0].sector: ${hint}`,
      `accounts[0].transactions[0].industry: ${hint}`,
    ]);
  });

  it("does not require a classification on other types", () => {
    const p = toRawPortfolio(
      portfolio([
        account("a", [
          buy("01-01-2024", "AAA", 2, 10),
          sell("01-02-2024", "AAA", 1, 12),
          dividend("01-03-2024", "AAA", 1, 1),
        ]),
      ])
    );
    expect(problemsOf(p)).toEqual([]);
  });

  it("rejects unknown transaction types", () => {
    const p = rawSample();
    p.accounts[0]!.transactions[0]!.type = "Buyy";
    expect(problemsOf(p)).toEqual([
      "accounts[0].transactions[0].type: expected one of Buy, Sell, Dividend, Interest",
    ]);
  });

  it("limits the message to 20 problems but keeps them all", () => {
    const p = rawSample();
    p.accounts[0]!.transactions = Array.from({ length: 25 }, () => ({
      ...p.accounts[0]!.transactions[0]!,
      fee: "x",
    }));
    try {
      validatePortfolio(p);
      expect.unreachable();
    } catch (e) {
      const err = e as PortfolioValidationError;
      expect(err.problems).toHaveLength(25);
      expect(err.message).toContain("…and 5 more");
    }
  });
});

describe("validatePortfolio account settings", () => {
  it("maps a dividend's fee to commission in dividend_fee: commission accounts", () => {
    const expected = portfolio([
      account(
        "tradeville",
        [dividend("01-06-2025", "TLV.RO", 10, 1, { currency: "RON", commission: 0.15 })],
        "RON",
        0,
        { dividendFee: "commission", w8ben: "01-01-2026" }
      ),
      account("xtb", [dividend("01-06-2025", "AAA", 10, 1, { tax: 1 })]),
    ]);
    const raw = toRawPortfolio(expected);
    const fees = (raw.accounts as Array<{ transactions: Json[] }>).map(
      (a) => a.transactions[0]!.fee
    );
    expect(fees).toEqual([0.15, 1]);
    const p = validatePortfolio(raw);
    expect(p).toEqual(expected);
    expect(p.accounts[0]!.transactions[0]).toMatchObject({
      commission: 0.15,
      taxWithheld: 0,
    });
  });

  it("rejects an unknown dividend_fee and a malformed account W-8BEN date", () => {
    const p = rawSample() as RawPortfolio & { accounts: Json[] };
    p.accounts[0]!.dividend_fee = "broker";
    p.accounts[0]!.w_8ben_activated_at = "2026-01-01";
    expect(problemsOf(p)).toEqual([
      "accounts[0].w_8ben_activated_at: expected a date as DD-MM-YYYY",
      "accounts[0].dividend_fee: expected one of tax, commission",
    ]);
  });

  it("accepts W-8BEN renewals after the first form and rejects bad ones", () => {
    const p = rawSample() as RawPortfolio & Json & { accounts: Json[] };
    p.accounts[0]!.w_8ben_activated_at = "10-06-2022";
    p.accounts[0]!.w_8ben_renewed_at = ["15-03-2026"];
    expect(validatePortfolio(p).accounts[0]!.w_8ben_renewed_at).toEqual(["15-03-2026"]);

    p.accounts[0]!.w_8ben_renewed_at = ["2026-03-15", "01-01-2022"];
    p.w_8ben_renewed_at = "15-03-2026";
    expect(problemsOf(p)).toEqual([
      "(root).w_8ben_renewed_at: expected a list of dates",
      "accounts[0].w_8ben_renewed_at[0]: expected a date as DD-MM-YYYY",
      "accounts[0].w_8ben_renewed_at[1]: expected a date after w_8ben_activated_at",
    ]);

    delete p.w_8ben_renewed_at;
    delete p.accounts[0]!.w_8ben_activated_at;
    p.accounts[0]!.w_8ben_renewed_at = ["15-03-2026"];
    expect(problemsOf(p)).toEqual([
      "accounts[0].w_8ben_renewed_at: renewals need w_8ben_activated_at (the first form)",
    ]);
  });
});

describe("validatePortfolio investment plan and targets", () => {
  const withPlan = (plan: unknown) => ({ ...rawSample(), investment_plan: plan });

  it("accepts a portfolio without a plan, and a full plan", () => {
    expect(problemsOf(rawSample())).toEqual([]);
    const p = validatePortfolio(
      withPlan({
        monthly_contribution: 500,
        contribution_currency: "€",
        drift_threshold_pp: 5,
        position_limit_pct: 10,
        currency_limit_pct: 70,
        default_mode: "peak",
      })
    );
    expect(p.investment_plan?.monthly_contribution).toBe(500);
  });

  it("reports each wrong plan field with its path", () => {
    expect(
      problemsOf(
        withPlan({
          monthly_contribution: -1,
          contribution_currency: "GBP",
          drift_threshold_pp: 101,
          position_limit_pct: "10",
          default_mode: "yolo",
        })
      )
    ).toEqual([
      "investment_plan.monthly_contribution: expected a number ≥ 0",
      "investment_plan.drift_threshold_pp: expected a number from 0 to 100",
      "investment_plan.position_limit_pct: expected a number",
      "investment_plan.contribution_currency: expected one of $, €, RON, DKK",
      "investment_plan.default_mode: expected one of contribute, rebalance, peak",
    ]);
    expect(problemsOf(withPlan([]))).toEqual([
      "investment_plan: expected an object",
    ]);
  });

  it("rejects negative targets", () => {
    expect(
      problemsOf({
        ...rawSample(),
        target_asset_class_distribution: { ETF: -5, Cash: 105 },
      })
    ).toEqual(["target_asset_class_distribution.ETF: expected a number ≥ 0"]);
  });
});
