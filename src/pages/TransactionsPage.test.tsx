import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TransactionsPage from "./TransactionsPage";
import { renderWithPortfolio } from "../test/renderWithPortfolio";
import { account, buy, dividend, portfolio } from "../test/fixtures";

// Sample portfolio in $, with 1 € = 5/4.5 $ (see test/fixtures makeRates).
const rows = () => screen.getAllByRole("row").slice(1); // skip header row

/** The stats card with this label (ignores table headers with the same text). */
function card(label: string) {
  const el = screen
    .getAllByText(label)
    .find((e) => e.closest("table") === null)!;
  return el.parentElement!;
}

describe("TransactionsPage", () => {
  it("lists every transaction with summary cards", () => {
    renderWithPortfolio(<TransactionsPage />);
    expect(
      screen.getByRole("heading", { name: "Transactions" })
    ).toBeInTheDocument();
    expect(rows()).toHaveLength(9);
    expect(within(card("Transaction Count")).getByText("9")).toBeVisible();
    // Buys: $1000 + $600 + $200 + €1000 + €30
    expect(within(card("Total Invested")).getByText("$2,944.44")).toBeVisible();
  });

  it("keeps commissions and withheld tax apart", () => {
    renderWithPortfolio(<TransactionsPage />);
    // Commissions: $1 + €2
    expect(within(card("Commissions")).getByText("$3.22")).toBeVisible();
    // Tax: sell $3 + dividend $3 + interest $1 + dividend €0.5
    expect(within(card("Tax Withheld")).getByText("$7.56")).toBeVisible();
  });

  it("shows money received net of tax and money paid including commission", async () => {
    renderWithPortfolio(<TransactionsPage />);
    const sellRow = rows().find((r) => within(r).queryByText("Sell"))!;
    expect(within(sellRow).getByText("$297.00")).toBeVisible(); // 4*75 - 3
    const firstBuy = rows().find((r) => within(r).queryByText("10 Jan 2024"))!;
    expect(within(firstBuy).getByText("$1,001.00")).toBeVisible(); // 10*100 + 1
  });

  it("filters by type and by search text", async () => {
    const user = userEvent.setup();
    renderWithPortfolio(<TransactionsPage />);

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter by type" }),
      "Dividend"
    );
    expect(rows()).toHaveLength(2);

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter by type" }),
      "__all__"
    );
    await user.type(
      screen.getByRole("textbox", { name: "Search symbol or name" }),
      "beta"
    );
    expect(rows()).toHaveLength(2); // BBB buy + BBB dividend
  });

  it("filters by account", async () => {
    const user = userEvent.setup();
    renderWithPortfolio(<TransactionsPage />);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter by account" }),
      "eur_broker"
    );
    expect(rows()).toHaveLength(3);
  });

  it("sorts from the keyboard and reports the order to assistive tech", async () => {
    const user = userEvent.setup();
    renderWithPortfolio(<TransactionsPage />);

    const dateHeader = screen.getByRole("columnheader", { name: /Date/ });
    expect(dateHeader).toHaveAttribute("aria-sort", "descending");
    expect(within(rows()[0]!).getByText("31 Dec 2025")).toBeVisible();

    const totalButton = screen.getByRole("button", { name: /Total/ });
    totalButton.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("columnheader", { name: /Total/ })).toHaveAttribute(
      "aria-sort",
      "descending"
    );
    expect(dateHeader).toHaveAttribute("aria-sort", "none");
    // Largest cash amount: the €1000 BBB buy plus €2 commission.
    expect(within(rows()[0]!).getByText("BBB")).toBeVisible();

    await user.keyboard(" "); // Space toggles to ascending
    expect(screen.getByRole("columnheader", { name: /Total/ })).toHaveAttribute(
      "aria-sort",
      "ascending"
    );
  });
});

describe("TransactionsPage dividend commission", () => {
  it("shows a dividend's broker charge as commission and nets it from the total", () => {
    const p = portfolio([
      account(
        "tradeville",
        [
          buy("01-01-2025", "TLV.RO", 100, 10, { currency: "RON" }),
          dividend("01-06-2025", "TLV.RO", 100, 1, {
            currency: "RON",
            commission: 1.5,
          }),
        ],
        "RON",
        0,
        { dividendFee: "commission" }
      ),
    ]);
    renderWithPortfolio(<TransactionsPage />, {
      portfolio: p,
      displayCurrency: "RON",
    });
    const plain = (s: string | null) => (s ?? "").replace(/\s/g, " ");
    const divRow = rows().find((r) => within(r).queryByText("Dividend"))!;
    const cells = within(divRow)
      .getAllByRole("cell")
      .map((c) => plain(c.textContent));
    // Columns: date, type, symbol, name, shares, price, commission, tax, total, note
    expect(cells[6]).toBe("RON 1.50");
    expect(cells[7]).toBe("-");
    expect(cells[8]).toBe("RON 98.50"); // 100 x 1 - 1.5
  });
});

describe("TransactionsPage sector filter", () => {
  it("keeps a sector's buys, sells and dividends, dropping interest", async () => {
    const user = userEvent.setup();
    renderWithPortfolio(<TransactionsPage />);
    const select = screen.getByRole("combobox", { name: "Filter by sector" });
    // AAA buy x2 and dividend, CCC buy.
    await user.selectOptions(select, "Technology");
    expect(rows()).toHaveLength(4);
    // DDD's buy and the sell that closed it.
    await user.selectOptions(select, "Healthcare");
    expect(
      rows().map((r) => within(r).getAllByRole("cell")[1]!.textContent)
    ).toEqual(expect.arrayContaining(["Buy", "Sell"]));
    expect(rows()).toHaveLength(2);
    await user.selectOptions(select, "All Sectors");
    expect(rows()).toHaveLength(9);
  });
});
