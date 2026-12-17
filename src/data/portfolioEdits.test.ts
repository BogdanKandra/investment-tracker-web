import { describe, expect, it } from "vitest";
import {
  addAccount,
  applyEdit,
  addTransaction,
  deleteAccount,
  deleteTransaction,
  PortfolioEditError,
  setInvestmentPlan,
  setTargetDistribution,
  todayDdMmYyyy,
  updateAccount,
  updateTransaction,
} from "./portfolioEdits";
import type { RawPortfolio, RawTransaction } from "./rawPortfolio";

const buyRaw = (date: string, symbol: string): RawTransaction => ({
  date,
  type: "Buy",
  symbol,
  name: symbol,
  shares: 1,
  price: 10,
  currency: "$",
  fee: 0,
  note: "",
  sector: "Technology",
  industry: "Software—Application",
});

function sample(): RawPortfolio {
  return {
    updated_at: "01-01-2026",
    target_asset_class_distribution: { Stocks: 100 },
    accounts: [
      {
        account_name: "a",
        cash: 10,
        currency: "$",
        transactions: [
          buy("01-01-2025", "A1"),
          buy("01-03-2025", "A2"),
          buy("01-03-2025", "A3"),
        ],
      },
      { account_name: "b", cash: 0, currency: "€", transactions: [] },
    ],
    watchlist: [],
  };
}
function buy(date: string, symbol: string) {
  return buyRaw(date, symbol);
}
const symbols = (p: RawPortfolio, account = 0) =>
  p.accounts[account]!.transactions.map((t) => t.symbol);

describe("transaction edits", () => {
  it("inserts by date, after same-day entries", () => {
    const p = sample();
    expect(symbols(addTransaction(p, "a", buy("01-03-2025", "NEW")))).toEqual(
      ["A1", "A2", "A3", "NEW"]
    );
    expect(symbols(addTransaction(p, "a", buy("15-02-2025", "NEW")))).toEqual(
      ["A1", "NEW", "A2", "A3"]
    );
    expect(symbols(addTransaction(p, "a", buy("01-01-2020", "NEW")))).toEqual(
      ["NEW", "A1", "A2", "A3"]
    );
  });

  it("does not modify its input", () => {
    const p = sample();
    const copy = structuredClone(p);
    addTransaction(p, "a", buy("01-01-2026", "X"));
    deleteTransaction(p, { account: "a", index: 0 });
    expect(p).toEqual(copy);
  });

  it("deletes by account and position", () => {
    expect(symbols(deleteTransaction(sample(), { account: "a", index: 1 })))
      .toEqual(["A1", "A3"]);
  });

  it("updates in place, re-sorting when the date changes", () => {
    const p = sample();
    const moved = updateTransaction(
      p,
      { account: "a", index: 0 },
      "a",
      buy("01-06-2025", "A1")
    );
    expect(symbols(moved)).toEqual(["A2", "A3", "A1"]);
  });

  it("moves a transaction to another account", () => {
    const p = updateTransaction(
      sample(),
      { account: "a", index: 2 },
      "b",
      buy("01-03-2025", "A3")
    );
    expect(symbols(p, 0)).toEqual(["A1", "A2"]);
    expect(symbols(p, 1)).toEqual(["A3"]);
  });

  it("copies a Buy's sector and industry to the symbol's other Buys", () => {
    const p = addTransaction(
      sample(),
      "b",
      buy("01-01-2025", "A1"),
    );
    const reclassified = {
      ...buy("01-06-2025", "A1"),
      sector: "Healthcare",
      industry: "Biotechnology",
    };
    const next = updateTransaction(
      p,
      { account: "b", index: 0 },
      "b",
      reclassified
    );
    const a1 = next.accounts
      .flatMap((a) => a.transactions)
      .filter((t) => t.symbol === "A1");
    expect(a1).toHaveLength(2);
    for (const t of a1) {
      expect(t).toMatchObject({ sector: "Healthcare", industry: "Biotechnology" });
    }
    // Other symbols keep theirs; the input is untouched.
    expect(next.accounts[0]!.transactions[1]!.sector).toBe("Technology");
    expect(p.accounts[0]!.transactions[0]!.sector).toBe("Technology");
  });

  it("rejects unknown accounts and positions", () => {
    expect(() => addTransaction(sample(), "zzz", buy("01-01-2025", "X")))
      .toThrow(PortfolioEditError);
    expect(() => deleteTransaction(sample(), { account: "a", index: 9 }))
      .toThrow('No transaction #10 in "a".');
    // A failed move leaves nothing half-done.
    expect(() =>
      updateTransaction(sample(), { account: "a", index: 0 }, "zzz", buy("01-01-2025", "X"))
    ).toThrow(PortfolioEditError);
  });
});

describe("account edits", () => {
  const settings = {
    account_name: "c",
    cash: 5,
    currency: "RON" as const,
  };

  it("adds an account in the file's key order", () => {
    const p = addAccount(sample(), {
      ...settings,
      w_8ben_activated_at: "02-01-2026",
      dividend_fee: "commission",
    });
    const c = p.accounts[2]!;
    expect(Object.keys(c)).toEqual([
      "account_name",
      "cash",
      "currency",
      "w_8ben_activated_at",
      "dividend_fee",
      "transactions",
    ]);
  });

  it("writes optional settings only when set", () => {
    const c = addAccount(sample(), { ...settings, dividend_fee: "tax" })
      .accounts[2]!;
    expect(c).not.toHaveProperty("dividend_fee");
    expect(c).not.toHaveProperty("w_8ben_activated_at");
  });

  it("updates settings and renames, keeping transactions", () => {
    const p = updateAccount(sample(), "a", {
      account_name: "renamed",
      cash: 99,
      currency: "$",
      dividend_fee: "commission",
    });
    expect(p.accounts[0]).toMatchObject({
      account_name: "renamed",
      cash: 99,
      dividend_fee: "commission",
    });
    expect(symbols(p)).toEqual(["A1", "A2", "A3"]);
    // Clearing a setting removes the key.
    const cleared = updateAccount(p, "renamed", {
      account_name: "renamed",
      cash: 99,
      currency: "$",
    });
    expect(cleared.accounts[0]).not.toHaveProperty("dividend_fee");
  });

  it("refuses duplicate or empty names", () => {
    expect(() => addAccount(sample(), { ...settings, account_name: "a" }))
      .toThrow('An account named "a" already exists.');
    expect(() => updateAccount(sample(), "a", { ...settings, account_name: "b" }))
      .toThrow(PortfolioEditError);
    expect(() => addAccount(sample(), { ...settings, account_name: " " }))
      .toThrow("Account name is required.");
  });

  it("deletes only empty accounts", () => {
    expect(deleteAccount(sample(), "b").accounts.map((a) => a.account_name))
      .toEqual(["a"]);
    expect(() => deleteAccount(sample(), "a")).toThrow(/still has transactions/);
  });
});

describe("todayDdMmYyyy", () => {
  it("formats the file's date format", () => {
    expect(todayDdMmYyyy(new Date(2026, 10, 30))).toBe("30-11-2026");
    expect(todayDdMmYyyy(new Date(2026, 0, 5))).toBe("05-01-2026");
  });
});

describe("plan and target edits", () => {
  it("adds the plan right after the targets, dropping empty fields", () => {
    const next = setInvestmentPlan(sample(), {
      monthly_contribution: 300,
      contribution_currency: "€",
      default_mode: undefined,
    });
    expect(Object.keys(next)).toEqual([
      "updated_at",
      "target_asset_class_distribution",
      "investment_plan",
      "accounts",
      "watchlist",
    ]);
    expect(next.investment_plan).toEqual({
      monthly_contribution: 300,
      contribution_currency: "€",
    });
  });

  it("replaces an existing plan in place", () => {
    const once = setInvestmentPlan(sample(), { monthly_contribution: 1 });
    const twice = setInvestmentPlan(once, { drift_threshold_pp: 3 });
    expect(Object.keys(twice)).toEqual(Object.keys(once));
    expect(twice.investment_plan).toEqual({ drift_threshold_pp: 3 });
  });

  it("rejects a plan with an empty or negative number", () => {
    expect(() =>
      setInvestmentPlan(sample(), { monthly_contribution: NaN })
    ).toThrow(PortfolioEditError);
    expect(() =>
      setInvestmentPlan(sample(), { drift_threshold_pp: -1 })
    ).toThrow("drift threshold pp must be a number of 0 or more.");
  });

  it("saves targets that add up to 100%", () => {
    const next = setTargetDistribution(sample(), {
      "US Stocks": 59.995,
      ETF: 40,
      Crypto: 0,
      Cash: 0.01,
    });
    expect(next.target_asset_class_distribution).toEqual({
      "US Stocks": 59.995,
      ETF: 40,
      Crypto: 0,
      Cash: 0.01,
    });
    expect(Object.keys(next)).toEqual(Object.keys(sample()));
  });

  it("rejects targets that don't add up, are out of range or empty", () => {
    expect(() =>
      setTargetDistribution(sample(), { ETF: 60, Cash: 37.5 })
    ).toThrow("Targets must add up to 100% (now 97.5%).");
    expect(() =>
      setTargetDistribution(sample(), { ETF: 110, Cash: -10 })
    ).toThrow("The target for ETF must be between 0 and 100.");
    expect(() => setTargetDistribution(sample(), {})).toThrow(
      "Set a target for at least one class."
    );
  });

  it("round-trips the plan through applyEdit and validation", () => {
    const { raw, portfolio } = applyEdit(
      sample(),
      (p) => setInvestmentPlan(p, { default_mode: "rebalance" }),
      new Date(2026, 11, 2)
    );
    expect(raw.investment_plan).toEqual({ default_mode: "rebalance" });
    expect(portfolio.investment_plan).toEqual({ default_mode: "rebalance" });
    expect(raw.updated_at).toBe("02-12-2026");
  });
});
