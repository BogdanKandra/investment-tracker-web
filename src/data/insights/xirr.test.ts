import { describe, expect, it } from "vitest";
import {
  holdingReturns,
  moneyWeightedReturn,
  portfolioReturn,
  securityFlows,
  xirr,
} from "./xirr";
import { buy, dividend, sell } from "../../test/fixtures";
import { getHoldings } from "../holdingAggregator";
import { account } from "../../test/fixtures";

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

describe("xirr", () => {
  it("finds the annual rate of a one-year investment", () => {
    // 2020 is a leap year: 366 days for a 10% gain.
    const r = xirr([
      { date: d(2020, 1, 1), amount: -1000 },
      { date: d(2021, 1, 1), amount: 1100 },
    ]);
    expect(r).toBeCloseTo(Math.pow(1.1, 365 / 366) - 1, 8);
  });

  it("matches Excel's documented XIRR example", () => {
    const r = xirr([
      { date: d(2008, 1, 1), amount: -10000 },
      { date: d(2008, 3, 1), amount: 2750 },
      { date: d(2008, 10, 30), amount: 4250 },
      { date: d(2009, 2, 15), amount: 3250 },
      { date: d(2009, 4, 1), amount: 2750 },
    ]);
    expect(r).toBeCloseTo(0.373363, 5);
  });

  it("solves a very large return", () => {
    // Tripling in 60 days.
    const r = xirr([
      { date: d(2025, 1, 1), amount: -100 },
      { date: d(2025, 3, 2), amount: 300 },
    ])!;
    const expected = Math.pow(3, 365 / 60) - 1;
    expect(Math.abs(r - expected) / expected).toBeLessThan(1e-6);
  });

  it("has no answer for flows of one sign or on one day", () => {
    expect(
      xirr([
        { date: d(2025, 1, 1), amount: 100 },
        { date: d(2025, 6, 1), amount: 100 },
      ])
    ).toBeNull();
    expect(
      xirr([
        { date: d(2025, 1, 1), amount: -100 },
        { date: d(2025, 1, 1), amount: 110 },
      ])
    ).toBeNull();
    expect(xirr([])).toBeNull();
  });
});

describe("securityFlows", () => {
  it("counts commissions, sell tax and net dividends; bonus shares are free", () => {
    const flows = securityFlows([
      buy("01-01-2025", "AAA", 10, 100, { commission: 2 }),
      buy("01-02-2025", "AAA", 1, 0), // bonus share
      dividend("01-03-2025", "AAA", 11, 1, { tax: 1, commission: 0.5 }),
      sell("01-04-2025", "AAA", 5, 120, { tax: 3 }),
    ]);
    expect(flows.map((f) => f.amount)).toEqual([-1002, 9.5, 597]);
  });

  it("converts amounts with the given function", () => {
    const flows = securityFlows(
      [buy("01-01-2025", "AAA", 1, 10, { currency: "€" })],
      (a, c) => (c === "€" ? a * 2 : a)
    );
    expect(flows[0]!.amount).toBe(-20);
  });
});

describe("moneyWeightedReturn", () => {
  it("does not annualise a period shorter than a year", () => {
    const r = moneyWeightedReturn(
      [{ date: d(2026, 6, 1), amount: -100 }],
      110,
      d(2026, 12, 1)
    );
    expect(r.annualized).toBe(false);
    expect(r.rate).toBeCloseTo(0.1, 8);
    expect(r.totalPnL).toBeCloseTo(10);
    expect(r.invested).toBe(100);
    expect(r.spanDays).toBe(183);
  });

  it("has no rate without flows", () => {
    expect(moneyWeightedReturn([], 0, d(2026, 1, 1)).rate).toBeNull();
  });
});

describe("holding and portfolio returns", () => {
  const accounts = [
    account("a", [
      buy("01-12-2024", "AAA", 10, 100),
      buy("01-12-2024", "DDD", 10, 10),
      sell("01-12-2025", "DDD", 10, 12),
    ]),
  ];
  const holdings = getHoldings(accounts);
  const prices = new Map([["AAA", 121]]);
  const today = d(2026, 12, 1);
  const same = (a: number) => a;

  it("values open holdings at the live price and closed ones by their flows", () => {
    const rows = holdingReturns(holdings, prices, today, same);
    const aaa = rows.find((r) => r.symbol === "AAA")!;
    // $1000 to $1210 over two years (730 days): 10% a year.
    expect(aaa.rate).toBeCloseTo(0.1, 6);
    expect(aaa.annualized).toBe(true);
    expect(aaa.totalPnL).toBeCloseTo(210);
    const ddd = rows.find((r) => r.symbol === "DDD")!;
    expect(ddd.closed).toBe(true);
    expect(ddd.rate).toBeCloseTo(0.2, 6);
  });

  it("marks a holding without a live price as valued at cost", () => {
    const rows = holdingReturns(holdings, new Map(), today, same);
    expect(rows.find((r) => r.symbol === "AAA")!.valuedAtCost).toBe(true);
  });

  it("combines every holding's flows for the portfolio", () => {
    const r = portfolioReturn(holdings, prices, today, same);
    expect(r.totalPnL).toBeCloseTo(230);
    expect(r.invested).toBeCloseTo(1100);
    expect(r.rate).toBeGreaterThan(0.1);
  });
});
