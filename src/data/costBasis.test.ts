import { describe, expect, it } from "vitest";
import {
  computeCostBasis,
  holdingPeriodBetween,
  matchAverageCost,
  oneYearMark,
} from "./costBasis";
import { buy, dividend, sell } from "../test/fixtures";

describe("computeCostBasis", () => {
  it("returns zeros for no transactions", () => {
    expect(computeCostBasis([])).toEqual({
      totalShares: 0,
      totalCost: 0,
      averageCost: 0,
      realizedPnL: 0,
      totalCommission: 0,
      totalTaxWithheld: 0,
    });
  });

  it("averages the cost of all purchases", () => {
    const r = computeCostBasis([
      buy("01-01-2024", "AAA", 10, 100),
      buy("01-02-2024", "AAA", 10, 200),
    ]);
    expect(r.totalShares).toBe(20);
    expect(r.totalCost).toBe(3000);
    expect(r.averageCost).toBe(150);
  });

  it("costs a sell at the average price and keeps that average for the rest", () => {
    const r = computeCostBasis([
      buy("01-01-2024", "AAA", 10, 100, { commission: 1 }),
      buy("01-02-2024", "AAA", 10, 200, { commission: 2 }),
      sell("01-03-2024", "AAA", 15, 300, { tax: 5 }),
    ]);
    // Average 150: 15 * (300 - 150) - 5 tax.
    expect(r.realizedPnL).toBe(2245);
    expect(r.totalShares).toBe(5);
    expect(r.totalCost).toBe(750);
    expect(r.averageCost).toBe(150);
    expect(r.totalCommission).toBe(3);
    expect(r.totalTaxWithheld).toBe(5);
  });

  it("processes transactions by date, not input order", () => {
    const r = computeCostBasis([
      sell("01-03-2024", "AAA", 5, 300),
      buy("01-02-2024", "AAA", 5, 200),
      buy("01-01-2024", "AAA", 5, 100),
    ]);
    expect(r.realizedPnL).toBe(5 * (300 - 150));
    expect(r.averageCost).toBe(150);
  });

  it("starts a fresh average after the position is closed", () => {
    const r = computeCostBasis([
      buy("01-01-2024", "AAA", 2, 10),
      sell("01-02-2024", "AAA", 2, 12),
      buy("01-03-2024", "AAA", 1, 20),
    ]);
    expect(r.realizedPnL).toBe(4);
    expect(r.averageCost).toBe(20);
  });

  it("ignores dividends", () => {
    const r = computeCostBasis([
      buy("01-01-2024", "AAA", 10, 100),
      dividend("01-06-2024", "AAA", 10, 1, { tax: 0.3 }),
    ]);
    expect(r.totalShares).toBe(10);
    expect(r.totalTaxWithheld).toBe(0);
    expect(r.realizedPnL).toBe(0);
  });
});

describe("matchAverageCost", () => {
  it("matches only the shares held when overselling", () => {
    const { sells, shares } = matchAverageCost([
      buy("01-01-2024", "AAA", 2, 10),
      sell("01-02-2024", "AAA", 5, 20),
    ]);
    expect(sells[0]).toMatchObject({ matchedShares: 2, costBasis: 20 });
    expect(shares).toBe(0);
  });

  it("treats float residue from fractional shares as fully sold", () => {
    const { shares, cost } = matchAverageCost([
      buy("01-01-2024", "AAA", 0.1, 10),
      buy("02-01-2024", "AAA", 0.2, 10),
      sell("01-02-2024", "AAA", 0.3, 20), // 0.1 + 0.2 !== 0.3 in floats
    ]);
    expect([shares, cost]).toEqual([0, 0]);
  });

  it("classifies the holding period by the oldest shares held", () => {
    const { sells } = matchAverageCost([
      buy("01-01-2024", "AAA", 5, 10),
      sell("30-12-2024", "AAA", 1, 10), // 364 days
      sell("02-01-2025", "AAA", 1, 10), // 367 days
    ]);
    expect(sells.map((s) => s.holdingPeriod)).toEqual([
      "underOneYear",
      "overOneYear",
    ]);
  });

  it("moves on to newer purchases once the oldest are sold", () => {
    const { sells } = matchAverageCost([
      buy("01-01-2024", "AAA", 5, 10),
      buy("01-06-2025", "AAA", 5, 10),
      sell("01-03-2025", "AAA", 5, 10), // sells the 2024 shares
      sell("01-07-2025", "AAA", 5, 10), // only June 2025 shares left
    ]);
    expect(sells.map((s) => s.holdingPeriod)).toEqual([
      "overOneYear",
      "underOneYear",
    ]);
  });

  it("has no holding period for a sell with nothing held", () => {
    const { sells } = matchAverageCost([sell("01-01-2024", "AAA", 1, 10)]);
    expect(sells[0]!.holdingPeriod).toBeNull();
  });
});

describe("bonus shares (Buy at price 0)", () => {
  const txs = [
    buy("01-03-2025", "TLV.RO", 170, 29),
    buy("21-07-2025", "TLV.RO", 32, 0), // free shares
    sell("10-09-2025", "TLV.RO", 202, 28),
  ];

  it("adds shares at no cost, so the whole sell is matched", () => {
    const { sells } = matchAverageCost(txs);
    expect(sells[0]).toMatchObject({ matchedShares: 202, costBasis: 170 * 29 });
  });

  it("raises the gain by the free shares' proceeds", () => {
    const r = computeCostBasis(txs);
    expect(r.totalShares).toBe(0);
    expect(r.realizedPnL).toBeCloseTo(202 * 28 - 170 * 29, 9); // 726
  });

  it("lowers the average cost while they are held", () => {
    const r = computeCostBasis(txs.slice(0, 2));
    expect(r.averageCost).toBeCloseTo((170 * 29) / 202, 9);
  });
});

describe("open purchases and the one-year mark", () => {
  it("keeps the purchases still held after a sell, oldest first", () => {
    const { openPurchases } = matchAverageCost([
      buy("01-01-2024", "AAA", 10, 100),
      buy("01-06-2024", "AAA", 5, 120),
      sell("01-09-2024", "AAA", 12, 130),
    ]);
    expect(openPurchases).toEqual([
      { date: new Date(2024, 5, 1), shares: 3 },
    ]);
  });

  it("starts over after the position is closed and bought again", () => {
    const { openPurchases } = matchAverageCost([
      buy("01-01-2024", "AAA", 10, 100),
      sell("01-02-2024", "AAA", 10, 110),
      buy("01-03-2025", "AAA", 2, 90),
    ]);
    expect(openPurchases).toEqual([
      { date: new Date(2025, 2, 1), shares: 2 },
    ]);
  });

  it("is empty when nothing is held", () => {
    expect(matchAverageCost([]).openPurchases).toEqual([]);
  });

  it("counts a holding as over a year from 365 days on", () => {
    const bought = new Date(2025, 0, 10);
    expect(holdingPeriodBetween(bought, new Date(2026, 0, 9))).toBe(
      "underOneYear"
    ); // 364 days
    expect(holdingPeriodBetween(bought, new Date(2026, 0, 10))).toBe(
      "overOneYear"
    ); // 365 days
    expect(holdingPeriodBetween(bought, new Date(2026, 0, 11))).toBe(
      "overOneYear"
    );
  });

  it("finds the first day over a year, across a leap day", () => {
    // 2024 is a leap year: 365 days after 01-01-2024 is 31-12-2024.
    expect(oneYearMark(new Date(2024, 0, 1))).toEqual(new Date(2024, 11, 31));
    expect(oneYearMark(new Date(2025, 0, 10))).toEqual(new Date(2026, 0, 10));
  });
});
