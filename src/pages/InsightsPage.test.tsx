import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import InsightsPage from "./InsightsPage";
import { renderWithPortfolio } from "../test/renderWithPortfolio";
import { mockFetch } from "../test/mockFetch";
import { samplePortfolio } from "../test/samplePortfolio";
import type { RawPortfolio } from "../data/rawPortfolio";
import type { PortfolioData } from "../types";

// Sample portfolio in $, with 1 € = 5/4.5 $. Live prices: AAA $150, BBB €60.
//   US Stocks:            AAA 15 sh x $150 = $2250 (cost $1600, since 10-01-2024)
//   International Stocks: BBB 20 sh x €60 = $1333.33, CCC at cost €30 = $33.33
//   Cash:                 $500 + €100 = $611.11
// Total $4227.78. Targets below: US 40, International 30, ETF 20, Cash 10.
// Drift: US +13.22 pp, International +2.33, ETF -20, Cash +4.45.
const insightsPortfolio: PortfolioData = {
  ...samplePortfolio,
  target_asset_class_distribution: {
    "US Stocks": 40,
    "International Stocks": 30,
    ETF: 20,
    Cash: 10,
  },
  investment_plan: { monthly_contribution: 500, contribution_currency: "$" },
};

const render = (opts: Parameters<typeof renderWithPortfolio>[1] = {}) =>
  renderWithPortfolio(<InsightsPage />, {
    portfolio: insightsPortfolio,
    ...opts,
  });

/** Waits for prices to load (the missing-price notice names CCC). */
const pricesLoaded = () => screen.findByText(/No live price for CCC/);

/** The card under a heading (h3). */
const cardOf = (name: string) =>
  screen.getByRole("heading", { name }).parentElement!;

const tradeRows = () =>
  within(within(cardOf("Trades")).getByRole("table"))
    .getAllByRole("row")
    .slice(1);

describe("InsightsPage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 30));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows every section", async () => {
    mockFetch();
    render();
    expect(screen.getByRole("heading", { name: "Insights" })).toBeVisible();
    for (const name of [
      "Plan settings",
      "Investment plan",
      "Concentration & exposure",
      "Tax-aware sell timing",
      "Returns",
      "Dividend income outlook",
    ]) {
      expect(screen.getByRole("heading", { name, level: 2 })).toBeVisible();
    }
    await pricesLoaded();
  });

  it("puts the contribution into the class furthest below target", async () => {
    mockFetch();
    render();
    await pricesLoaded();
    // $4727.78 with the contribution: ETF needs $945.56 and gets all $500;
    // nothing is held in it yet and the watchlist has no ETF.
    const rows = tradeRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("No holding yet — pick one");
    expect(rows[0]).toHaveTextContent("$500.00");
    expect(rows[0]).toHaveTextContent(
      "Nothing in this class on your watchlist either"
    );
    expect(within(cardOf("By asset class")).queryByText(/^Sell /)).toBeNull();
  });

  it("sells what is above its band in full rebalance, with tax", async () => {
    const user = userEvent.setup();
    mockFetch();
    render();
    await pricesLoaded();
    await user.click(screen.getByRole("button", { name: "Full rebalance" }));
    expect(
      screen.getByRole("button", { name: "Full rebalance" })
    ).toHaveAttribute("aria-pressed", "true");
    // US target $1891.11: sell $358.89 of AAA (2.3926 sh); held over a
    // year, so 3% of the $103.68 gain = $3.11. ETF gets $500 + $358.89.
    const sell = tradeRows().find((r) => r.textContent!.startsWith("Sell"))!;
    expect(sell).toHaveTextContent("AAA");
    expect(sell).toHaveTextContent("usd_broker");
    expect(sell).toHaveTextContent("$358.89");
    expect(sell).toHaveTextContent("2.3926");
    expect(sell).toHaveTextContent("$3.11");
    expect(sell).toHaveTextContent("3%");
    const buy = tradeRows().find((r) => r.textContent!.startsWith("Buy"))!;
    expect(buy).toHaveTextContent("$858.89");
  });

  it("drops the out-of-band flags when the band is wider than the drift", async () => {
    const user = userEvent.setup();
    mockFetch();
    render();
    await pricesLoaded();
    expect(screen.getAllByText("Out of band")).toHaveLength(2); // US, ETF
    const band = screen.getByLabelText("Drift band (pp)");
    await user.clear(band);
    await user.type(band, "25");
    expect(screen.queryByText("Out of band")).toBeNull();
  });

  it("ranks holdings by distance from their 52-week peak", async () => {
    const user = userEvent.setup();
    // Peaks: AAA $200 (price $150, 25% below), BBB €64 (€60, 6.25% below);
    // CCC has no history.
    mockFetch({ highs: { AAA: 200, BBB: 64 } });
    render();
    await pricesLoaded();
    await user.click(
      screen.getByRole("button", { name: "Distance from peak" })
    );
    const table = (
      await screen.findByRole("columnheader", { name: "52w peak" })
    ).closest("table")!;
    await waitFor(() =>
      expect(within(table).getByText("−25.0%")).toBeVisible()
    );
    const symbols = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((r) => within(r).getAllByRole("cell")[0]!.firstChild!.textContent);
    expect(symbols).toEqual(["AAA", "BBB", "CCC"]);
    expect(within(table).getByText("−6.3%")).toBeVisible();
    expect(within(table).getByText("$200.00")).toBeVisible();
    expect(screen.getByText("No price history for CCC.")).toBeVisible();
  });

  it("plans one account on its own when it is selected", async () => {
    mockFetch();
    render({ selectedAccount: "eur_broker" });
    await pricesLoaded();
    expect(
      screen.getByText(/this plan rebalances eur_broker on its own/)
    ).toBeVisible();
    const positions = screen.getByText("Positions").parentElement!;
    expect(positions).toHaveTextContent("2"); // BBB, CCC
    expect(within(cardOf("Largest positions")).queryByText("AAA")).toBeNull();
  });

  it("is read-only without the dev server", async () => {
    mockFetch();
    render();
    await pricesLoaded();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect(
      screen.getByText(/Changes here apply to this visit only/)
    ).toBeVisible();
  });

  it("saves the plan settings to the file", async () => {
    const user = userEvent.setup();
    mockFetch();
    const saved: RawPortfolio[] = [];
    render({ editable: true, onSave: (raw) => void saved.push(raw) });
    await pricesLoaded();
    const amount = screen.getByLabelText("Contribution");
    await user.clear(amount);
    await user.type(amount, "250");
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(amount).toHaveValue(500);
    await user.clear(amount);
    await user.type(amount, "250");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Saved the plan settings.")).toBeVisible();
    expect(saved[0]!.investment_plan).toEqual({
      monthly_contribution: 250,
      contribution_currency: "$",
      drift_threshold_pp: 5,
      position_limit_pct: 10,
      currency_limit_pct: 70,
      default_mode: "contribute",
    });
    expect(
      screen.queryByRole("button", { name: "Discard changes" })
    ).toBeNull();
  });

  it("saves targets only when they add up to 100%", async () => {
    const user = userEvent.setup();
    mockFetch();
    const saved: RawPortfolio[] = [];
    render({ editable: true, onSave: (raw) => void saved.push(raw) });
    await pricesLoaded();
    await user.click(
      screen.getByRole("button", { name: "Edit target allocation" })
    );
    const etf = screen.getByLabelText("ETF (%)");
    await user.clear(etf);
    await user.type(etf, "19");
    expect(screen.getByText(/Sum: 99%/)).toBeVisible();
    const save = screen.getByRole("button", { name: "Save targets" });
    expect(save).toBeDisabled();
    await user.clear(etf);
    await user.type(etf, "15");
    const crypto = screen.getByLabelText("Crypto (%)");
    await user.clear(crypto);
    await user.type(crypto, "5");
    expect(save).toBeEnabled();
    await user.click(save);
    expect(
      await screen.findByText("Saved the target allocation.")
    ).toBeVisible();
    expect(saved[0]!.target_asset_class_distribution).toEqual({
      "US Stocks": 40,
      "International Stocks": 30,
      ETF: 15,
      Cash: 10,
      Crypto: 5,
    });
  });

  it("says why a save failed", async () => {
    const user = userEvent.setup();
    mockFetch();
    render({
      editable: true,
      onSave: () => {
        throw new Error("The file changed on disk.");
      },
    });
    await pricesLoaded();
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Not saved. The file changed on disk."
    );
  });
});

describe("InsightsPage sector and industry exposure", () => {
  beforeEach(() => {
    mockFetch();
  });

  it("sums the securities by sector and by industry", async () => {
    render();
    await pricesLoaded();
    const sectors = cardOf("By sector (securities)");
    // AAA $2250 + CCC $33.33 = $2283.33 of $3616.67.
    expect(sectors).toHaveTextContent("Technology$2,283.33 · 63.1%");
    expect(sectors).toHaveTextContent("Industrials$1,333.33 · 36.9%");
    const industries = cardOf("By industry (securities)");
    expect(industries).toHaveTextContent("Semiconductors$33.33 · 0.9%");
  });
});
