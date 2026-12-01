import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createChart } from "lightweight-charts";
import PriceChart from "./PriceChart";
import { tradePricePoints } from "./tradePrices";
import { getHoldings } from "../../data/holdingAggregator";
import { account, buy, dividend, sell } from "../../test/fixtures";
import { mockFetch } from "../../test/mockFetch";

type Mocked = Record<string, ReturnType<typeof vi.fn>>;
/** The fake chart (see test/setup.ts) created by the last render. */
function lastChart(): Mocked {
  const results = vi.mocked(createChart).mock.results;
  return results[results.length - 1]!.value as unknown as Mocked;
}
const created = (fn: ReturnType<typeof vi.fn>) =>
  fn.mock.results[0]!.value as Mocked;

// A delisted stock: Yahoo (mockFetch) has no data for "GONE".
const gone = getHoldings(
  [
    account("usd", [
      buy("01-02-2025", "GONE", 10, 10),
      buy("01-02-2025", "GONE", 30, 14), // same day: averaged with the above
      buy("01-03-2025", "GONE", 5, 0), // bonus shares: left out of the line
      dividend("01-04-2025", "GONE", 1, 3),
      sell("08-04-2026", "GONE", 45, 20),
    ]),
  ],
  "usd"
)[0]!;

describe("tradePricePoints", () => {
  it("gives one share-weighted price per trading day, without bonus shares", () => {
    expect(tradePricePoints(gone)).toEqual([
      { time: "2025-02-01", value: (10 * 10 + 30 * 14) / 40 }, // 13
      { time: "2026-04-08", value: 20 },
    ]);
  });
});

describe("PriceChart", () => {
  it("plots the holding's own trades when no price history exists", async () => {
    mockFetch({ prices: {} });
    render(<PriceChart holding={gone} currentPrice={null} />);
    expect(
      await screen.findByText(/The line shows your own trade prices instead/)
    ).toBeVisible();

    const line = created(lastChart().addLineSeries!);
    expect(line.setData).toHaveBeenCalledWith([
      { time: "2025-02-01", value: 13 },
      { time: "2026-04-08", value: 20 },
    ]);
    const markers = (
      line.setMarkers!.mock.calls[0]![0] as Array<{ text: string }>
    ).map((m: { text: string }) => m.text);
    expect(markers).toEqual(
      expect.arrayContaining([
        "Buy 10@10.00",
        "Buy 30@14.00",
        "Bonus 5",
        "Sell 45@20.00",
      ])
    );
  });

  it("says history is unavailable when there are no trades to plot either", async () => {
    mockFetch({ prices: {} });
    const watchOnly = {
      ...gone,
      transactions: [],
    };
    render(<PriceChart holding={watchOnly} currentPrice={null} />);
    expect(await screen.findByText(/Price history unavailable/)).toBeVisible();
  });

  it("uses market history when Yahoo has it", async () => {
    mockFetch({ prices: { GONE: 25 } });
    render(<PriceChart holding={gone} currentPrice={25} />);
    await vi.waitFor(() => {
      const candles = created(lastChart().addCandlestickSeries!);
      expect(candles.setData).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ close: 25 })])
      );
    });
    expect(screen.queryByText(/own trade prices/)).toBeNull();
  });
});
