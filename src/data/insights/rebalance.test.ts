import { describe, expect, it } from "vitest";
import {
  estimateSellTax,
  planRebalance,
  waterFill,
  type PlanInput,
} from "./rebalance";
import { buildPositions, type ToDisplay } from "./positions";
import { account, buy, makeRates } from "../../test/fixtures";
import { convertCurrency } from "../../utils/currency";
import type { Account } from "../../types";

const TODAY = new Date(2026, 11, 1);
const rates = makeRates();
const usd: ToDisplay = (a, c) => convertCurrency(a, c, "$", rates);

const etf = (date: string, symbol: string, shares: number, price: number) =>
  buy(date, symbol, shares, price, { name: `${symbol} World ETF` });

function plan(
  accounts: Account[],
  prices: Record<string, number>,
  overrides: Partial<PlanInput> & Pick<PlanInput, "targets">
) {
  const positions = buildPositions(accounts, new Map(Object.entries(prices)), usd);
  const cash = accounts.reduce((s, a) => s + usd(a.cash, a.currency), 0);
  return planRebalance({
    positions,
    cash,
    contribution: 0,
    mode: "contribute",
    driftThresholdPp: 5,
    today: TODAY,
    rates,
    toDisplay: usd,
    ...overrides,
  });
}

const byClass = (p: ReturnType<typeof plan>, c: string) =>
  p.classes.find((r) => r.assetClass === c)!;

describe("waterFill", () => {
  it("levels the largest gaps first when the budget is short", () => {
    expect(waterFill([100, 200], 100)).toEqual([0, 100]);
    expect(waterFill([100, 200, 50], 200)).toEqual([50, 150, 0]);
  });

  it("fills every gap when the budget covers them", () => {
    expect(waterFill([100, 200], 500)).toEqual([100, 200]);
  });

  it("gives nothing to negative gaps or with no budget", () => {
    expect(waterFill([-50, 0], 100)).toEqual([0, 0]);
    expect(waterFill([10, 20], 0)).toEqual([0, 0]);
  });
});

describe("planRebalance", () => {
  // AAA (US) 10 sh bought at 100, now 120 -> $1200; VT (ETF) 5 sh at 100 -> $500.
  const base = () => [
    account("usd", [
      buy("01-01-2025", "AAA", 10, 100),
      etf("01-01-2025", "VT", 5, 100),
    ]),
  ];
  const prices = { AAA: 120, VT: 100 };
  const targets = { "US Stocks": 50, ETF: 50 };

  it("puts a contribution into the class below its band, without selling", () => {
    // $1700 + $300 = $2000; ETF needs $1000 - $500 = $500, gets all $300.
    const p = plan(base(), prices, { targets, contribution: 300 });
    expect(byClass(p, "ETF").buy).toBeCloseTo(300);
    expect(byClass(p, "ETF").outOfBand).toBe(true);
    expect(byClass(p, "US Stocks").sell).toBe(0);
    expect(p.trades).toHaveLength(1);
    expect(p.trades[0]).toMatchObject({ side: "buy", symbol: "VT", account: "usd" });
    expect(p.trades[0]!.shares).toBeCloseTo(3);
    expect(p.totals.cashAfter).toBeCloseTo(0);
  });

  it("sells what is above the band in full rebalance, with tax at source", () => {
    // Target $850 each: sell $350 of AAA (2.9167 sh), buy $350 of VT.
    const p = plan(base(), prices, { targets, mode: "rebalance" });
    const sell = p.trades.find((t) => t.side === "sell")!;
    expect(sell.symbol).toBe("AAA");
    expect(sell.amountDisplay).toBeCloseTo(350);
    expect(sell.shares).toBeCloseTo(350 / 120);
    // Held since 01-01-2025: over a year, 3% in 2026 on a $20/sh gain.
    expect(sell.tax).toMatchObject({ holdingPeriod: "overOneYear", rate: 0.03 });
    expect(sell.tax!.tax).toBeCloseTo((350 / 120) * 20 * 0.03);
    expect(p.totals.taxDisplay).toBeCloseTo(sell.tax!.tax);
    // In RON at the BNR 2026 average (not the test rates).
    expect(p.totals.taxRon).toBeGreaterThan(p.totals.taxDisplay);
    expect(p.trades.find((t) => t.side === "buy")!.amountDisplay).toBeCloseTo(
      350
    );
    expect(byClass(p, "US Stocks").pctAfter).toBeCloseTo(50);
  });

  it("spreads money within the band over the remaining shortfalls", () => {
    // US $1000, ETF $900: both within 5 pp; $100 goes to ETF (largest gap).
    const accounts = [
      account("usd", [
        buy("01-01-2025", "AAA", 10, 100),
        etf("01-01-2025", "VT", 9, 100),
      ]),
    ];
    const p = plan(accounts, { AAA: 100, VT: 100 }, { targets, contribution: 100 });
    expect(byClass(p, "ETF").buy).toBeCloseTo(100);
    expect(byClass(p, "US Stocks").buy).toBeCloseTo(0);
    const more = plan(accounts, { AAA: 100, VT: 100 }, { targets, contribution: 300 });
    expect(byClass(more, "ETF").buy).toBeCloseTo(200);
    expect(byClass(more, "US Stocks").buy).toBeCloseTo(100);
  });

  it("keeps part of a contribution as cash when cash is below target", () => {
    const accounts = [account("usd", [buy("01-01-2025", "AAA", 8, 100)], "$", 200)];
    const p = plan(accounts, { AAA: 100 }, {
      targets: { "US Stocks": 80, Cash: 20 },
      contribution: 100,
    });
    expect(byClass(p, "US Stocks").buy).toBeCloseTo(80);
    expect(byClass(p, "Cash").buy).toBeCloseTo(20);
    expect(p.totals.cashAfter).toBeCloseTo(220);
  });

  it("invests cash beyond its band even without selling", () => {
    const accounts = [account("usd", [buy("01-01-2025", "AAA", 5, 100)], "$", 500)];
    const p = plan(accounts, { AAA: 100 }, {
      targets: { "US Stocks": 90, Cash: 10 },
    });
    expect(byClass(p, "Cash").sell).toBeCloseTo(400);
    expect(byClass(p, "US Stocks").buy).toBeCloseTo(400);
    expect(p.totals.cashAfter).toBeCloseTo(100);
  });

  it("asks to pick a holding for a class with none, suggesting the watchlist", () => {
    const p = plan(
      [account("usd", [buy("01-01-2025", "AAA", 10, 100)])],
      { AAA: 100 },
      {
        targets: { "US Stocks": 50, Crypto: 50 },
        mode: "rebalance",
        watchlist: [
          { symbol: "BTC-EUR", currency: "€", note: "" },
          { symbol: "AAA", currency: "$", note: "" },
        ],
      }
    );
    expect(byClass(p, "Crypto").noHoldings).toBe(true);
    const pick = p.trades.find((t) => t.assetClass === "Crypto")!;
    expect(pick).toMatchObject({ symbol: null, side: "buy", suggestions: ["BTC-EUR"] });
    expect(pick.amountDisplay).toBeCloseTo(500);
  });

  it("buys the most underweight holding and sells the most overweight one", () => {
    // US: AAA $1200, BBB $200; ETF: VT $100, VX $500. Targets 50/50 of $2000.
    const accounts = [
      account("usd", [
        buy("01-01-2025", "AAA", 12, 100),
        buy("01-01-2025", "BBB", 2, 100),
        etf("01-01-2025", "VT", 1, 100),
        etf("01-01-2025", "VX", 5, 100),
      ]),
    ];
    const p = plan(accounts, { AAA: 100, BBB: 100, VT: 100, VX: 100 }, {
      targets,
      mode: "rebalance",
    });
    // Each class ends at $1000, $500 per holding: sell $400 AAA, buy $400 VT.
    expect(p.trades.map((t) => [t.side, t.symbol, Math.round(t.amountDisplay)])).toEqual([
      ["sell", "AAA", 400],
      ["buy", "VT", 400],
    ]);
  });

  it("sells from the account where the shares are held over a year first", () => {
    const accounts = [
      account("new", [buy("01-10-2026", "AAA", 10, 100)]),
      account("old", [buy("01-01-2025", "AAA", 10, 100)]),
      account("etf", [etf("01-01-2025", "VT", 10, 100)]),
    ];
    const p = plan(accounts, { AAA: 110, VT: 100 }, {
      targets: { "US Stocks": 40, ETF: 60 },
      mode: "rebalance",
    });
    const sells = p.trades.filter((t) => t.side === "sell");
    // $2200 of AAA to $1280: a $920 sell fits in the "old" account ($1100).
    expect(sells.map((s) => s.account)).toEqual(["old"]);
    expect(sells[0]!.tax!.holdingPeriod).toBe("overOneYear");
  });

  it("warns about targets that don't add up, held classes without one, unknown names", () => {
    const p = plan(
      [
        account("usd", [
          buy("01-01-2025", "AAA", 1, 100),
          buy("01-01-2025", "SAP.DE", 1, 100, { currency: "€" }),
        ]),
      ],
      { AAA: 100, "SAP.DE": 100 },
      { targets: { "US Stocks": 40, Stocks: 40 } }
    );
    expect(p.warnings).toEqual([
      "Targets add up to 80%, not 100%; they are scaled to 100%.",
      "International Stocks has no target, so it is treated as 0%.",
      'No holding is classed as "Stocks"; known classes are US Stocks, International Stocks, ETF, Crypto, Cash.',
    ]);
    expect(byClass(p, "US Stocks").targetPct).toBeCloseTo(50);
  });

  it("sizes trades in the holding's own currency", () => {
    // BBB €60 a share; €1 = $1.1111.
    const p = plan(
      [account("eur", [buy("01-01-2025", "BBB", 10, 50, { currency: "€", name: "Beta ETF" })], "€")],
      { BBB: 60 },
      { targets: { ETF: 100 }, contribution: usd(100, "€") }
    );
    expect(p.trades[0]!.amountNative).toBeCloseTo(100);
    expect(p.trades[0]!.shares).toBeCloseTo(100 / 60);
  });
});

describe("estimateSellTax", () => {
  const position = (date: string, price: number, live = true) =>
    buildPositions(
      [account("a", [buy(date, "AAA", 10, 100)])],
      new Map(live ? [["AAA", price]] : []),
      usd
    )[0]!;

  it("uses the under-a-year rate and says when the shares pass a year", () => {
    const t = estimateSellTax(position("01-06-2026", 150), 10, TODAY, rates, usd);
    expect(t).toMatchObject({
      holdingPeriod: "underOneYear",
      rate: 0.06,
      gain: 500,
      tax: 30,
      year: 2026,
      isFallback: false,
      gainIsEstimate: false,
    });
    expect(t.crossesOneYearOn).toEqual(new Date(2027, 5, 1));
  });

  it("owes nothing on a loss", () => {
    expect(estimateSellTax(position("01-06-2026", 80), 10, TODAY, rates, usd).tax).toBe(0);
  });

  it("flags a year without configured rates and a gain without a live price", () => {
    const t = estimateSellTax(
      position("01-06-2026", 0, false),
      10,
      new Date(2027, 1, 1),
      rates,
      usd
    );
    expect(t.isFallback).toBe(true);
    expect(t.gainIsEstimate).toBe(true);
    expect(t.gain).toBe(0);
  });
});
