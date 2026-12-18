import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import ManagePage from "./ManagePage";
import { PortfolioProvider } from "../context/PortfolioContext";
import { renderWithPortfolio } from "../test/renderWithPortfolio";
import {
  account,
  buy,
  dividend,
  portfolio,
  toRawPortfolio,
} from "../test/fixtures";
import { samplePortfolio } from "../test/samplePortfolio";
import { PortfolioSaveError } from "../api/portfolioFile";
import type { RawPortfolio } from "../data/rawPortfolio";

// Sample accounts: usd_broker ($, 6 transactions), eur_broker (€, 3).
// "Today" is 30 Nov 2026, so new transactions default to that date and go
// last in their account.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 30));
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(
  options: { onSave?: (raw: RawPortfolio) => void | Promise<void> } = {}
) {
  const saves: RawPortfolio[] = [];
  const onSave =
    options.onSave ??
    ((raw: RawPortfolio) => {
      saves.push(raw);
    });
  renderWithPortfolio(<ManagePage />, { editable: true, onSave });
  return { saves, user: userEvent.setup() };
}

const form = (name: string) => screen.getByRole("form", { name });
const usd = (raw: RawPortfolio) => raw.accounts[0]!.transactions;
const last = <T,>(xs: T[]): T | undefined => xs[xs.length - 1];

describe("ManagePage", () => {
  it("explains that editing needs the dev server when read-only", () => {
    renderWithPortfolio(<ManagePage />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Editing needs the local dev server"
    );
    expect(
      screen.queryByRole("button", { name: "Add transaction" })
    ).toBeNull();
  });

  it("adds a Buy, prefilling details of a known symbol", async () => {
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    expect(f.getByLabelText("Account")).toHaveValue("usd_broker");
    await user.type(f.getByLabelText("Symbol"), "AAA");
    expect(f.getByLabelText("Name")).toHaveValue("Alpha Corp");
    await user.type(f.getByLabelText("Shares"), "2");
    await user.type(f.getByLabelText("Price"), "155,5");
    await user.clear(f.getByLabelText("Commission"));
    await user.type(f.getByLabelText("Commission"), "1");
    await user.click(f.getByRole("button", { name: "Add" }));

    expect(saves).toHaveLength(1);
    const added = last(usd(saves[0]!));
    expect(added).toEqual({
      date: "30-11-2026",
      type: "Buy",
      symbol: "AAA",
      name: "Alpha Corp",
      shares: 2,
      price: 155.5,
      currency: "$",
      fee: 1,
      note: "Accumulation", // usd_broker already holds AAA
      country: "USA",
      // Prefilled from AAA's earlier buys.
      sector: "Technology",
      industry: "Software—Application",
    });
    expect(saves[0]!.updated_at).toBe("30-11-2026");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Added Buy AAA on 30 Nov 2026."
    );
    expect(screen.queryByRole("form", { name: "Add transaction" })).toBeNull();
  });

  it("updates prefilled details when the symbol changes, keeping typed ones", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    const symbol = f.getByLabelText("Symbol");
    const name = f.getByLabelText("Name");
    await user.type(symbol, "AAA");
    expect(name).toHaveValue("Alpha Corp");

    // Another known symbol replaces the prefilled name and currency.
    await user.clear(symbol);
    await user.type(symbol, "BBB");
    expect(name).toHaveValue("Beta SE");
    expect(f.getByLabelText("Currency")).toHaveValue("€");

    // An unknown symbol clears what the previous one filled in, and the
    // currency goes back to the account's.
    await user.type(symbol, "X");
    expect(name).toHaveValue("");
    expect(f.getByLabelText("Currency")).toHaveValue("$");

    // A name the user typed stays when the symbol changes.
    await user.type(name, "My name");
    await user.clear(symbol);
    await user.type(symbol, "AAA");
    expect(name).toHaveValue("My name");
  });

  it("keeps a currency the user picked when the symbol turns unknown", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.type(f.getByLabelText("Symbol"), "AAA");
    await user.selectOptions(f.getByLabelText("Currency"), "€");
    await user.type(f.getByLabelText("Symbol"), "X");
    expect(f.getByLabelText("Currency")).toHaveValue("€");
  });

  it("enters a dividend as 1 share, keeping shares the user typed", async () => {
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    const type = f.getByLabelText("Type");
    await user.selectOptions(type, "Dividend");
    expect(f.getByLabelText("Shares held")).toHaveValue("1");
    // Leaving the type takes the default back; typed shares stay.
    await user.selectOptions(type, "Buy");
    expect(f.getByLabelText("Shares")).toHaveValue("");
    await user.type(f.getByLabelText("Shares"), "7");
    await user.selectOptions(type, "Dividend");
    expect(f.getByLabelText("Shares held")).toHaveValue("7");

    await user.clear(f.getByLabelText("Shares held"));
    await user.selectOptions(type, "Buy");
    await user.selectOptions(type, "Dividend");
    await user.type(f.getByLabelText("Symbol"), "AAA");
    await user.type(f.getByLabelText("Dividend per share"), "2.5");
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(last(usd(saves[0]!))).toMatchObject({
      type: "Dividend",
      symbol: "AAA",
      shares: 1,
      price: 2.5,
    });
  });

  it("prefills an interest's country from the account's past interest", async () => {
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    const country = f.getByLabelText("Country");
    await user.selectOptions(f.getByLabelText("Type"), "Interest");
    expect(country).toHaveValue("Romania"); // usd_broker's earlier interest
    // eur_broker has no interest yet, so the default goes away.
    await user.selectOptions(f.getByLabelText("Account"), "eur_broker");
    expect(country).toHaveValue("");
    await user.selectOptions(f.getByLabelText("Account"), "usd_broker");
    expect(country).toHaveValue("Romania");
    // Back to a security type, the interest default is cleared.
    await user.selectOptions(f.getByLabelText("Type"), "Dividend");
    expect(country).toHaveValue("");

    // A typed country is kept when the account changes.
    await user.selectOptions(f.getByLabelText("Type"), "Interest");
    await user.clear(country);
    await user.type(country, "USA");
    await user.selectOptions(f.getByLabelText("Account"), "eur_broker");
    expect(country).toHaveValue("USA");
    await user.selectOptions(f.getByLabelText("Account"), "usd_broker");
    await user.type(f.getByLabelText("Amount"), "3");
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(last(usd(saves[0]!))).toMatchObject({
      type: "Interest",
      amount: 3,
      country: "USA",
    });
  });

  it("adds Interest with an amount instead of security fields", async () => {
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.selectOptions(f.getByLabelText("Type"), "Interest");
    expect(f.queryByLabelText("Symbol")).toBeNull();
    await user.selectOptions(f.getByLabelText("Account"), "eur_broker");
    expect(f.getByLabelText("Currency")).toHaveValue("€"); // follows the account
    await user.type(f.getByLabelText("Amount"), "4.2");
    expect(f.getByLabelText("Note")).toHaveValue("Free Funds Interest");
    await user.clear(f.getByLabelText("Note"));
    await user.type(f.getByLabelText("Note"), "Free funds");
    await user.click(f.getByRole("button", { name: "Add" }));

    expect(last(saves[0]!.accounts[1]!.transactions)).toEqual({
      date: "30-11-2026",
      type: "Interest",
      amount: 4.2,
      currency: "€",
      fee: 0,
      note: "Free funds",
    });
  });

  it("shows field errors and saves nothing for an incomplete form", async () => {
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(saves).toHaveLength(0);
    expect(f.getByText("Symbol is required.")).toBeVisible();
    expect(f.getByLabelText("Shares")).toHaveAttribute("aria-invalid", "true");
    expect(f.getByText("Shares must be a number above zero.")).toBeVisible();
  });

  it("edits a transaction and re-sorts it by date", async () => {
    const { saves, user } = setup();
    await user.click(
      screen.getByRole("button", { name: "Edit Sell DDD on 01 Mar 2025" })
    );
    const f = within(form("Edit transaction"));
    expect(f.getByLabelText("Price")).toHaveValue("75");
    expect(f.getByLabelText("Tax withheld")).toHaveValue("3");
    await user.clear(f.getByLabelText("Price"));
    await user.type(f.getByLabelText("Price"), "80");
    fireEvent.change(f.getByLabelText("Date"), {
      target: { value: "2026-01-15" },
    });
    await user.click(f.getByRole("button", { name: "Save changes" }));

    const txs = usd(saves[0]!);
    expect(txs).toHaveLength(6);
    // Moved after the 2025 entries.
    expect(last(txs)).toMatchObject({
      date: "15-01-2026",
      type: "Sell",
      symbol: "DDD",
      price: 80,
      fee: 3,
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Saved Sell DDD on 15 Jan 2026."
    );
  });

  it("moves a transaction to another account", async () => {
    const { saves, user } = setup();
    await user.click(
      screen.getByRole("button", { name: "Edit Interest on 31 Dec 2025" })
    );
    const f = within(form("Edit transaction"));
    await user.selectOptions(f.getByLabelText("Account"), "eur_broker");
    await user.click(f.getByRole("button", { name: "Save changes" }));
    expect(usd(saves[0]!)).toHaveLength(5);
    expect(last(saves[0]!.accounts[1]!.transactions)).toMatchObject({
      type: "Interest",
    });
  });

  it("deletes a transaction only after confirming", async () => {
    const { saves, user } = setup();
    await user.click(
      screen.getByRole("button", { name: "Delete Buy CCC on 06 Feb 2025" })
    );
    expect(saves).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(saves).toHaveLength(0);

    await user.click(
      screen.getByRole("button", { name: "Delete Buy CCC on 06 Feb 2025" })
    );
    await user.click(
      screen.getByRole("button", {
        name: "Confirm delete Buy CCC on 06 Feb 2025",
      })
    );
    expect(saves[0]!.accounts[1]!.transactions.map((t) => t.symbol)).toEqual([
      "BBB",
      "BBB",
    ]);
    expect(screen.queryByRole("button", { name: /Buy CCC/ })).toBeNull();
  });

  it("names the dividend fee by the account's setting", async () => {
    const p = portfolio([
      account(
        "tradeville",
        [
          dividend("01-06-2025", "TLV.RO", 10, 1, {
            currency: "RON",
            commission: 0.2,
          }),
        ],
        "RON",
        0,
        { dividendFee: "commission" }
      ),
      account("xtb", [buy("01-01-2025", "AAA", 1, 1)]),
    ]);
    renderWithPortfolio(<ManagePage />, { portfolio: p, editable: true });
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", {
        name: "Edit Dividend TLV.RO on 01 Jun 2025",
      })
    );
    const f = within(form("Edit transaction"));
    expect(f.getByLabelText("Broker commission")).toHaveValue("0.2");
    await user.selectOptions(f.getByLabelText("Account"), "xtb");
    expect(f.getByLabelText("Tax withheld")).toBeVisible();
  });

  it("keeps the form open and explains when the save is refused", async () => {
    const { user } = setup({
      onSave: () => {
        throw new PortfolioSaveError(
          "The portfolio file changed on disk since it was loaded. Reload the page and try again.",
          409
        );
      },
    });
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.selectOptions(f.getByLabelText("Type"), "Interest");
    await user.type(f.getByLabelText("Amount"), "1");
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Not saved. The portfolio file changed on disk"
    );
    expect(form("Add transaction")).toBeVisible();
  });

  it("edits account settings, adds and deletes accounts", async () => {
    const { saves, user } = setup();
    await user.click(
      screen.getByRole("button", { name: "Edit account usd_broker" })
    );
    let f = within(form("Edit account usd_broker"));
    await user.clear(f.getByLabelText("Cash"));
    await user.type(f.getByLabelText("Cash"), "750.25");
    fireEvent.change(f.getByLabelText("W-8BEN date"), {
      target: { value: "2026-01-02" },
    });
    expect(f.getByText(/In effect until 31 Dec 2029/)).toBeVisible();
    await user.click(f.getByRole("button", { name: "Add renewal" }));
    fireEvent.change(f.getByLabelText("W-8BEN renewal 1"), {
      target: { value: "2029-11-20" },
    });
    expect(f.getByText(/In effect until 31 Dec 2032/)).toBeVisible();
    await user.click(f.getByRole("button", { name: "Save changes" }));
    expect(saves[0]!.accounts[0]).toMatchObject({
      account_name: "usd_broker",
      cash: 750.25,
      w_8ben_activated_at: "02-01-2026",
      w_8ben_renewed_at: ["20-11-2029"],
    });
    expect(saves[0]!.accounts[0]).not.toHaveProperty("dividend_fee");

    await user.click(screen.getByRole("button", { name: "Add account" }));
    f = within(form("Add account"));
    await user.type(f.getByLabelText("Account name"), "tradeville");
    await user.selectOptions(f.getByLabelText("Currency"), "RON");
    await user.selectOptions(
      f.getByLabelText("Dividend fee means"),
      "commission"
    );
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(saves[1]!.accounts[2]).toEqual({
      account_name: "tradeville",
      cash: 0,
      currency: "RON",
      dividend_fee: "commission",
      transactions: [],
    });

    // Accounts with transactions can't be deleted; the new empty one can.
    expect(
      screen.getByRole("button", { name: "Delete account usd_broker" })
    ).toBeDisabled();
    await user.click(
      screen.getByRole("button", { name: "Delete account tradeville" })
    );
    await user.click(
      screen.getByRole("button", { name: "Confirm delete account tradeville" })
    );
    expect(saves[2]!.accounts.map((a) => a.account_name)).toEqual([
      "usd_broker",
      "eur_broker",
    ]);
  });

  it("refuses a duplicate account name", async () => {
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const f = within(form("Add account"));
    await user.type(f.getByLabelText("Account name"), "eur_broker");
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(saves).toHaveLength(0);
    expect(screen.getByRole("alert")).toHaveTextContent(
      'An account named "eur_broker" already exists.'
    );
  });

  it("filters the list", async () => {
    const { user } = setup();
    expect(screen.getByText("9 transactions")).toBeVisible();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter by type" }),
      "Dividend"
    );
    expect(screen.getByText("2 transactions")).toBeVisible();
    await user.type(
      screen.getByRole("searchbox", { name: "Search symbol, name or note" }),
      "beta"
    );
    expect(screen.getByText("1 transactions")).toBeVisible();
  });
});

describe("ManagePage with the real provider and the dev-server API", () => {
  it("loads the file through the API and saves with its version", async () => {
    const raw = toRawPortfolio(samplePortfolio);
    const requests: Array<{ method: string; body?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("exchangerate-api.com"))
          return Response.json({}, { status: 503 });
        if (url === "/api/portfolio") {
          const method = init?.method ?? "GET";
          requests.push({
            method,
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
          });
          return method === "PUT"
            ? Response.json({ file: "portfolio.json", version: "v2" })
            : Response.json({
                file: "portfolio.json",
                version: "v1",
                data: raw,
              });
        }
        return Response.json({}, { status: 404 });
      })
    );
    render(
      <MemoryRouter>
        <PortfolioProvider>
          <ManagePage />
        </PortfolioProvider>
      </MemoryRouter>
    );
    const user = userEvent.setup();
    expect(await screen.findByText("data/portfolio.json")).toBeVisible();

    await user.click(
      screen.getByRole("button", { name: "Delete Buy CCC on 06 Feb 2025" })
    );
    await user.click(
      screen.getByRole("button", {
        name: "Confirm delete Buy CCC on 06 Feb 2025",
      })
    );
    expect(
      await screen.findByText("Deleted Buy CCC on 06 Feb 2025.")
    ).toBeVisible();

    const put = requests.find((r) => r.method === "PUT")!;
    expect(put.body).toMatchObject({ version: "v1" });
    const saved = (put.body as { data: RawPortfolio }).data;
    expect(saved.updated_at).toBe("30-11-2026");
    expect(saved.accounts[1]!.transactions).toHaveLength(2);

    // The next save uses the version returned by the first.
    await user.click(
      screen.getByRole("button", { name: "Delete Interest on 31 Dec 2025" })
    );
    await user.click(
      screen.getByRole("button", {
        name: "Confirm delete Interest on 31 Dec 2025",
      })
    );
    await screen.findByText("Deleted Interest on 31 Dec 2025.");
    expect(requests.filter((r) => r.method === "PUT")[1]!.body).toMatchObject({
      version: "v2",
    });
  });
});

describe("ManagePage note suggestions", () => {
  // Sample: usd_broker holds 15 AAA; DDD was bought and fully sold.
  it("suggests Initiation or Accumulation for a Buy", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    const note = f.getByLabelText("Note");
    expect(note).toHaveValue("Initiation");
    await user.type(f.getByLabelText("Symbol"), "AAA");
    expect(note).toHaveValue("Accumulation");
    // DDD is no longer held, so buying it again starts a new position.
    await user.clear(f.getByLabelText("Symbol"));
    await user.type(f.getByLabelText("Symbol"), "DDD");
    expect(note).toHaveValue("Initiation");
  });

  it("suggests Total or Partial Sell from the shares held", async () => {
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.selectOptions(f.getByLabelText("Type"), "Sell");
    await user.type(f.getByLabelText("Symbol"), "AAA");
    await user.type(f.getByLabelText("Shares"), "5");
    expect(f.getByLabelText("Note")).toHaveValue("Partial Sell");
    await user.type(f.getByLabelText("Shares"), "{Backspace}15");
    expect(f.getByLabelText("Note")).toHaveValue("Total Sell");
    await user.type(f.getByLabelText("Price"), "160");
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(last(usd(saves[0]!))).toMatchObject({
      type: "Sell",
      shares: 15,
      note: "Total Sell",
    });
  });

  it("leaves a dividend's note empty and reuses an account's interest note", async () => {
    const p = portfolio([
      account("xtb", [buy("01-01-2025", "AAA", 1, 1)]),
      account("savings", [], "RON"),
    ]);
    // Give the savings account a previous interest payment with its own note.
    const raw = toRawPortfolio(p) as unknown as RawPortfolio;
    raw.accounts[1]!.transactions.push({
      date: "31-10-2026",
      type: "Interest",
      amount: 5,
      currency: "RON",
      fee: 0.5,
      note: "Savings Account Interest",
    });
    const { validatePortfolio } = await import("../data/validatePortfolio");
    renderWithPortfolio(<ManagePage />, {
      portfolio: validatePortfolio(raw),
      editable: true,
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.selectOptions(f.getByLabelText("Type"), "Dividend");
    expect(f.getByLabelText("Note")).toHaveValue("");
    await user.selectOptions(f.getByLabelText("Type"), "Interest");
    expect(f.getByLabelText("Note")).toHaveValue("Free Funds Interest");
    await user.selectOptions(f.getByLabelText("Account"), "savings");
    expect(f.getByLabelText("Note")).toHaveValue("Savings Account Interest");
  });

  it("stops suggesting once a note is typed, and resumes if it is cleared", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    const note = f.getByLabelText("Note");
    await user.clear(note);
    await user.type(note, "Bought the dip");
    await user.type(f.getByLabelText("Symbol"), "AAA");
    expect(note).toHaveValue("Bought the dip");
    await user.clear(note);
    await user.type(f.getByLabelText("Symbol"), "{Backspace}");
    expect(note).toHaveValue("Initiation"); // "AA" isn't held
  });

  it("keeps an existing transaction's note when editing", async () => {
    const p = portfolio([
      account("xtb", [
        buy("01-01-2025", "AAA", 10, 1, { note: "Initiation" }),
        buy("01-02-2025", "AAA", 5, 1, { note: "My own note" }),
      ]),
    ]);
    renderWithPortfolio(<ManagePage />, { portfolio: p, editable: true });
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Edit Buy AAA on 01 Feb 2025" })
    );
    const f = within(form("Edit transaction"));
    await user.type(f.getByLabelText("Shares"), "0");
    expect(f.getByLabelText("Note")).toHaveValue("My own note");
  });

  it("offers notes already used with the type", async () => {
    const p = portfolio([
      account("xtb", [
        buy("01-01-2025", "AAA", 10, 1, { note: "Initiation" }),
        buy("01-02-2025", "AAA", 5, 1, { note: "Accumulation" }),
      ]),
    ]);
    renderWithPortfolio(<ManagePage />, { portfolio: p, editable: true });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const note = within(form("Add transaction")).getByLabelText("Note");
    const list = document.getElementById(note.getAttribute("list")!)!;
    expect(
      [...list.querySelectorAll("option")].map((o) => o.value).sort()
    ).toEqual(["Accumulation", "Initiation"]);
  });

  it("shows symbol and note in separate columns", () => {
    setup();
    const header = screen
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(header).toEqual(expect.arrayContaining(["Symbol", "Note"]));
  });
});

describe("ManagePage bonus shares", () => {
  it("adds bonus shares as a Buy at price 0, without price or fee fields", async () => {
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.selectOptions(f.getByLabelText("Type"), "Bonus");
    expect(f.queryByLabelText("Price")).toBeNull();
    expect(f.queryByLabelText("Commission")).toBeNull();
    expect(f.getByLabelText("Note")).toHaveValue("Bonus Shares");
    await user.type(f.getByLabelText("Symbol"), "AAA");
    await user.type(f.getByLabelText("Shares"), "3");
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(last(usd(saves[0]!))).toMatchObject({
      type: "Buy",
      symbol: "AAA",
      shares: 3,
      price: 0,
      fee: 0,
      note: "Bonus Shares",
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Added Bonus shares AAA on 30 Nov 2026."
    );
    // Listed and editable as bonus shares.
    await user.click(
      screen.getByRole("button", {
        name: "Edit Bonus shares AAA on 30 Nov 2026",
      })
    );
    expect(within(form("Edit transaction")).getByLabelText("Type")).toHaveValue(
      "Bonus"
    );
  });
});

describe("ManagePage sector and industry", () => {
  /** Answers Yahoo searches for NEWCO; everything else is not found. */
  function stubSearch() {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (
        url.includes("/api/yahoo/v1/finance/search") &&
        url.includes("NEWCO")
      ) {
        return new Response(
          JSON.stringify({
            quotes: [
              {
                symbol: "NEWCO",
                quoteType: "EQUITY",
                longname: "NewCo Inc.",
                sector: "Technology",
                industry: "Semiconductors",
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ quotes: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks for them on buys only", async () => {
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.type(f.getByLabelText("Symbol"), "NEWCO");
    await user.type(f.getByLabelText("Shares"), "1");
    await user.type(f.getByLabelText("Price"), "10");
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(saves).toHaveLength(0);
    expect(f.getByText("Sector is required.")).toBeVisible();
    expect(f.getByText("Industry is required.")).toBeVisible();

    await user.selectOptions(f.getByLabelText("Type"), "Sell");
    expect(f.queryByLabelText("Sector")).toBeNull();
    expect(f.queryByLabelText("Industry")).toBeNull();
  });

  it("prefills them from the symbol's buys, or fixed labels for crypto", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    const symbol = f.getByLabelText("Symbol");
    await user.type(symbol, "BBB");
    expect(f.getByLabelText("Sector")).toHaveValue("Industrials");
    expect(f.getByLabelText("Industry")).toHaveValue("Aerospace & Defense");
    expect(f.getByText("Applies to every buy of BBB")).toBeVisible();

    await user.clear(symbol);
    await user.type(symbol, "BTC-EUR");
    expect(f.getByLabelText("Sector")).toHaveValue("Cryptocurrency");
    expect(f.getByLabelText("Industry")).toHaveValue("Cryptocurrency");
  });

  it("looks them up on request, with the name when empty", async () => {
    const fetch = stubSearch();
    const { saves, user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.type(f.getByLabelText("Symbol"), "NEWCO");
    // Nothing is fetched until asked.
    expect(fetch).not.toHaveBeenCalledWith(
      expect.stringContaining("/finance/search")
    );
    await user.click(f.getByRole("button", { name: "Look up" }));
    expect(await f.findByDisplayValue("Semiconductors")).toBeVisible();
    expect(f.getByLabelText("Sector")).toHaveValue("Technology");
    expect(f.getByLabelText("Name")).toHaveValue("NewCo Inc.");

    await user.type(f.getByLabelText("Shares"), "1");
    await user.type(f.getByLabelText("Price"), "10");
    await user.click(f.getByRole("button", { name: "Add" }));
    expect(last(usd(saves[0]!))).toMatchObject({
      symbol: "NEWCO",
      sector: "Technology",
      industry: "Semiconductors",
    });
  });

  it("says so when the lookup finds nothing", async () => {
    stubSearch();
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Add transaction" }));
    const f = within(form("Add transaction"));
    await user.type(f.getByLabelText("Symbol"), "ZZZZ");
    await user.click(f.getByRole("button", { name: "Look up" }));
    expect(await f.findByText("Not found, enter it manually.")).toBeVisible();
    expect(f.getByLabelText("Sector")).toHaveValue("");
  });
});
