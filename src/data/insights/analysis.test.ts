import { describe, expect, it } from "vitest";
import {
  concentrationWarnings,
  effectiveHoldings,
  exposureBy,
  hhi,
} from "./concentration";
import {
  lossHarvestCandidates,
  upcomingOneYearCrossings,
} from "./taxTiming";
import { dividendOutlook, w8benAlerts } from "./dividendOutlook";
import { peakDistances, yearPeak } from "./peakDistance";
import { buildPositions, groupBySymbol, type ToDisplay } from "./positions";
import {
  account,
  buy,
  dividend,
  portfolio,
  sell,
} from "../../test/fixtures";

const TODAY = new Date(2026, 11, 1);
const same: ToDisplay = (a) => a;
const positionsOf = (
  accounts: Parameters<typeof buildPositions>[0],
  prices: Record<string, number>
) => buildPositions(accounts, new Map(Object.entries(prices)), same);

describe("concentration", () => {
  it("computes the HHI and its effective number of positions", () => {
    expect(hhi([1, 1, 1, 1])).toBeCloseTo(0.25);
    expect(effectiveHoldings(hhi([1, 1, 1, 1]))).toBeCloseTo(4);
    expect(hhi([5])).toBe(1);
    expect(hhi([])).toBe(0);
    expect(effectiveHoldings(0)).toBe(0);
  });

  it("sums exposure by key, largest first, with weights adding to 100", () => {
    const rows = exposureBy(
      [
        { k: "USA", v: 30 },
        { k: "Germany", v: 50 },
        { k: "USA", v: 20 },
      ],
      (i) => i.k,
      (i) => i.v
    );
    expect(rows).toEqual([
      { key: "USA", value: 50, weight: 50 },
      { key: "Germany", value: 50, weight: 50 },
    ]);
  });

  it("warns above the limits, but not for ETFs or at the limit", () => {
    const groups = groupBySymbol(
      positionsOf(
        [
          account("a", [
            buy("01-01-2025", "AAA", 1, 30),
            buy("01-01-2025", "BBB", 1, 10),
            buy("01-01-2025", "VT", 1, 60, { name: "World ETF" }),
          ]),
        ],
        {}
      )
    );
    const warnings = concentrationWarnings(
      groups,
      [
        { key: "$", value: 80, weight: 80 },
        { key: "€", value: 20, weight: 20 },
      ],
      { positionPct: 10, currencyPct: 80 }
    );
    // AAA 30% is flagged, BBB at exactly 10% and the ETF at 60% are not;
    // $ at exactly 80% is not.
    expect(warnings).toEqual([
      { kind: "position", key: "AAA", weight: 30, limit: 10 },
    ]);
  });
});

describe("tax-aware sell timing", () => {
  const accounts = [
    account("a", [
      buy("15-01-2026", "SOON", 10, 100), // over a year on 15-01-2027
      buy("01-06-2026", "LATER", 10, 100), // on 01-06-2027: beyond 90 days
      buy("01-01-2025", "OLD", 10, 100), // already over a year
      buy("20-12-2025", "LOSS", 10, 100), // at a loss
      buy("01-02-2026", "NOPRICE", 10, 100),
    ]),
  ];
  const positions = positionsOf(accounts, {
    SOON: 150,
    LATER: 150,
    OLD: 150,
    LOSS: 80,
  });

  it("lists gains that pass the one-year mark within the window", () => {
    const rows = upcomingOneYearCrossings(positions, TODAY, same);
    expect(rows.map((r) => r.position.symbol)).toEqual(["SOON"]);
    const [soon] = rows;
    expect(soon!.crossesOn).toEqual(new Date(2027, 0, 15));
    expect(soon!.daysLeft).toBe(45);
    // 2027 has no rates yet: 2026's 6% now and 3% after.
    expect(soon!.rateNow).toBe(0.06);
    expect(soon!.rateAfter).toBe(0.03);
    expect(soon!.isFallback).toBe(true);
    expect(soon!.savingDisplay).toBeCloseTo(500 * 0.03);
  });

  it("lists live-priced positions at a loss, largest loss first", () => {
    const rows = lossHarvestCandidates(positions, TODAY);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      loss: -200,
      lossPct: -20,
      holdingPeriod: "underOneYear",
    });
  });
});

describe("dividend outlook", () => {
  const usd = account(
    "usd",
    [
      buy("01-01-2025", "AAA", 10, 40, { country: "USA" }),
      dividend("01-12-2025", "AAA", 10, 5), // a year ago to the day: left out
      dividend("15-12-2025", "AAA", 10, 1, { tax: 1 }),
      dividend("01-06-2026", "AAA", 10, 1, { tax: 1 }),
      buy("01-07-2026", "AAA", 10, 50),
    ],
    "$"
  );

  it("projects the last 12 months' per-share amounts on today's shares", () => {
    const positions = positionsOf([usd], { AAA: 50 });
    const { rows, totals } = dividendOutlook([usd], positions, TODAY, same);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      payments: 2,
      grossT12m: 20,
      netT12m: 18,
      perShareT12m: 2,
      shares: 20,
      projectedGross: 40,
      isUs: true,
    });
    expect(rows[0]!.projectedNet).toBeCloseTo(36);
    expect(rows[0]!.yieldPct).toBeCloseTo(4); // $2 a year on $50
    expect(totals.receivedNetT12m).toBe(18);
    expect(totals.yieldPct).toBeCloseTo(4); // $40 on $1000
  });

  it("spreads a dividend recorded as 1 share at the total over the shares held", () => {
    const acct = account(
      "usd",
      [
        buy("01-01-2026", "AAA", 10, 40),
        dividend("15-01-2026", "AAA", 1, 5), // $5 on 10 shares: $0.50
        buy("01-03-2026", "AAA", 10, 40),
        // Bought on the payment day, so not paid on: $10 on 20 shares.
        buy("01-06-2026", "AAA", 5, 40),
        dividend("01-06-2026", "AAA", 1, 10),
      ],
      "$"
    );
    const positions = positionsOf([acct], { AAA: 50 });
    const { rows } = dividendOutlook([acct], positions, TODAY, same);
    expect(rows[0]).toMatchObject({ grossT12m: 15, shares: 25 });
    expect(rows[0]!.perShareT12m).toBeCloseTo(1);
    expect(rows[0]!.projectedGross).toBeCloseTo(25);
    expect(rows[0]!.yieldPct).toBeCloseTo(2); // $1 a year on $50
  });

  it("uses the last shares held when all were sold before the payment", () => {
    const acct = account(
      "usd",
      [
        buy("01-01-2026", "AAA", 10, 40),
        sell("10-01-2026", "AAA", 10, 45),
        dividend("15-01-2026", "AAA", 1, 5), // paid on the 10 sold
        buy("01-02-2026", "AAA", 4, 40),
      ],
      "$"
    );
    const positions = positionsOf([acct], { AAA: 50 });
    const { rows } = dividendOutlook([acct], positions, TODAY, same);
    expect(rows[0]!.perShareT12m).toBeCloseTo(0.5);
    expect(rows[0]!.projectedGross).toBeCloseTo(2);
  });

  it("alerts on W-8BEN forms that expire soon, have expired, or are missing", () => {
    const own = account("own", [], "$", 0, { w8ben: "01-01-2022" });
    const p = portfolio([usd, own], { w_8ben_activated_at: "01-01-2023" });
    const positions = positionsOf([usd], { AAA: 50 });
    const { rows } = dividendOutlook([usd], positions, TODAY, same);
    const alerts = w8benAlerts(p, [usd, own], rows, TODAY);
    expect(alerts[0]!.extraTaxPerYear).toBeCloseTo(40 * 0.2);
    expect(alerts).toEqual([
      {
        accounts: ["usd"],
        status: "expiring",
        validUntil: new Date(2026, 11, 31),
        daysLeft: 30,
        usProjectedGross: 40,
        extraTaxPerYear: expect.closeTo(8),
      },
      {
        accounts: ["own"],
        status: "expired",
        validUntil: new Date(2025, 11, 31),
        daysLeft: -335,
        usProjectedGross: 0,
        extraTaxPerYear: 0,
      },
    ]);

    const none = portfolio([usd]);
    expect(w8benAlerts(none, [usd], rows, TODAY)).toMatchObject([
      { accounts: ["usd"], status: "missing", validUntil: null },
    ]);
  });
});

describe("distance from the 52-week peak", () => {
  it("finds the highest high and the first day it was reached", () => {
    const bar = (time: string, high: number) => ({
      time,
      open: high,
      high,
      low: high,
      close: high,
    });
    expect(
      yearPeak([bar("2026-01-02", 10), bar("2026-03-04", 12), bar("2026-05-06", 12)])
    ).toEqual({ peak: 12, peakDate: "2026-03-04" });
    expect(yearPeak([])).toBeNull();
  });

  it("ranks holdings furthest below their peak first, unknowns last", () => {
    const groups = groupBySymbol(
      positionsOf(
        [
          account("a", [
            buy("01-01-2025", "NEAR", 1, 100),
            buy("01-01-2025", "FAR", 1, 100),
            buy("01-01-2025", "ABOVE", 1, 100),
            buy("01-01-2025", "NOHIST", 1, 100),
            buy("01-01-2025", "NOPRICE", 1, 100),
            buy("01-01-2025", "LOADING", 1, 100),
            buy("01-01-2025", "VT", 1, 100, { name: "World ETF" }),
          ]),
        ],
        { NEAR: 95, FAR: 60, ABOVE: 130, NOHIST: 100, LOADING: 100, VT: 80 }
      )
    );
    const peak = (p: number) => ({ peak: p, peakDate: "2026-06-01" });
    const peaks = new Map([
      ["NEAR", peak(100)],
      ["FAR", peak(100)],
      ["ABOVE", peak(120)],
      ["NOHIST", null],
      ["NOPRICE", peak(100)],
      ["VT", peak(100)],
    ]);
    const rows = peakDistances(groups, peaks, new Set(["ETF"]));
    expect(rows.map((r) => [r.symbol, r.distancePct])).toEqual([
      ["FAR", 40],
      ["VT", 20],
      ["NEAR", 5],
      ["ABOVE", 0],
      ["LOADING", null],
      ["NOHIST", null],
      ["NOPRICE", null],
    ]);
    const by = (s: string) => rows.find((r) => r.symbol === s)!;
    expect(by("FAR").distanceAbs).toBe(40);
    expect(by("ABOVE").atPeak).toBe(true);
    // Only the ETF is in a class below target, and it is 20% off its peak.
    expect(rows.filter((r) => r.accumulate).map((r) => r.symbol)).toEqual([
      "VT",
    ]);
    expect(by("NOHIST").reason).toBe("No price history");
    expect(by("NOPRICE").reason).toBe("No live price");
    expect(by("LOADING").reason).toBe("Loading price history…");
  });
});
