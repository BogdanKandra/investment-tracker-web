import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TaxesPage from "./TaxesPage";
import { renderWithPortfolio } from "../test/renderWithPortfolio";
import { samplePortfolio } from "../test/samplePortfolio";
import { account, buy, dividend, interest, portfolio } from "../test/fixtures";

// All values in RON, converted at the recorded 2025 BNR yearly averages
// (USD 4.4705, EUR 5.0415). Only non-RON display currencies use the live
// test rates (1 $ = 4.5 RON, 1 € = 5 RON).
// Sample income, all in 2025 (so taxes are due in 2026):
//   DDD sell: 4 @ 75 against 4 @ 50 -> gross $100, tax $3, net $97
//   AAA dividend $30, $3 withheld (USA, after W-8BEN on 01-01-2025)
//   BBB dividend €20, €0.5 withheld (Germany)
//   Interest $10, $1 withheld (Romania)

/** The stats card with this label (ignores table headers with the same text). */
function card(label: string) {
  const el = screen
    .getAllByText(label)
    .find((e) => e.closest("table") === null)!;
  return el.parentElement!;
}

/** The <section> under the h2 whose name matches. */
function section(name: RegExp) {
  return screen.getByRole("heading", { level: 2, name }).closest("section")!;
}

/** The block holding a label and its value (label's parent). */
const labelled = (scope: HTMLElement, label: string) =>
  within(scope).getByText(label).parentElement!;

/** A portfolio with RON dividends only (no conversion, no withholding). */
const ronDividends = (...txs: Array<[date: string, amount: number]>) =>
  portfolio([
    account(
      "ron",
      [
        buy("01-01-2024", "RRR", 1, 1, { currency: "RON" }),
        ...txs.map(([date, amount]) =>
          dividend(date, "RRR", 1, amount, { currency: "RON" })
        ),
      ],
      "RON"
    ),
  ]);

describe("TaxesPage", () => {
  // Several sections default to the current year.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 25));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("totals the realised profit for the year", async () => {
    const user = userEvent.setup();
    renderWithPortfolio(<TaxesPage />);
    expect(screen.getByRole("heading", { name: "Taxes" })).toBeVisible();

    const pnl = section(/Realised Profit/);
    expect(within(pnl).getByRole("combobox", { name: /^Year/ })).toHaveValue(
      "2025"
    );
    expect(
      within(card("Sell Transactions (incl. losses)")).getByText("1")
    ).toBeVisible();
    // At the 2025 BNR average (USD 4.4705): $3, $100, $97
    const taxCard = card("Income Tax Paid");
    expect(within(taxCard).getByText("RON 13.41")).toBeVisible();
    // Held 394 days (01-02-2024 to 01-03-2025): 1% expected, i.e. $1
    expect(within(taxCard).getByText("Expected: RON 4.47")).toBeVisible();
    expect(within(card("Gross Profit")).getByText("RON 447.05")).toBeVisible();
    expect(within(card("Net Profit")).getByText("RON 433.64")).toBeVisible();

    const row = within(within(pnl).getAllByRole("row")[1]!);
    expect(row.getByText("DDD")).toBeVisible();
    expect(row.getByText("RON 1,341.15")).toBeVisible(); // 4 * 75 * 4.4705
    expect(row.getByText("RON 894.10")).toBeVisible(); // 4 * 50 * 4.4705
    expect(within(pnl).getByText("Total for 2025 (RON)")).toBeVisible();

    // $3 withheld is 3% of the gain, not the expected 1%.
    expect(within(pnl).getByRole("status")).toHaveTextContent(
      "1 of 1 sells in 2025 have withheld tax more than 0.5% away from the expected rate"
    );
    expect(row.getByText("RON 13.41")).toHaveAttribute(
      "title",
      "Withheld 3.0% of the gain; expected 1.0% (held a year or more)"
    );

    await user.selectOptions(
      within(pnl).getByRole("combobox", { name: /^Currency/ }),
      "$"
    );
    expect(within(card("Gross Profit")).getByText("$100.00")).toBeVisible();
    expect(within(card("Net Profit")).getByText("$97.00")).toBeVisible();
    expect(within(pnl).getByText("Total for 2025 (USD)")).toBeVisible();
  });

  it("shows the W-8BEN tax saved on post-treaty USD dividends", () => {
    renderWithPortfolio(<TaxesPage />);
    const w8 = section(/^W-8BEN Treaty/);
    expect(within(w8).getByText("Active since 01 Jan 2025")).toBeVisible();
    // Signed in 2025: in effect until the end of 2028.
    expect(
      within(w8).getByText(
        /stays in effect until 31 December of the third year/
      )
    ).toHaveTextContent("Valid until 31 Dec 2028.");
    // $30 gross = 134.12 RON at the 2025 average; saved 30% - 10% of it
    expect(
      within(labelled(w8, "Total Tax Saved (RON)")).getByText("RON 26.82")
    ).toBeVisible();
    const row = within(within(w8).getAllByRole("row")[1]!);
    expect(row.getByText("2025")).toBeVisible();
    expect(row.getByText("RON 134.12")).toBeVisible();
    expect(row.getByText("RON 13.41")).toBeVisible(); // $3 withheld
  });

  it("says when a W-8BEN has run out", () => {
    vi.setSystemTime(new Date(2029, 0, 15));
    renderWithPortfolio(<TaxesPage />);
    const note = within(section(/^W-8BEN Treaty/)).getByText(
      /stays in effect until/
    );
    expect(note).toHaveTextContent(
      "Expired 31 Dec 2028: file a new one with the broker, then add it as a renewal."
    );
    expect(
      within(
        screen.getByRole("heading", { level: 2, name: /^W-8BEN Treaty/ })
      ).getByText("Expired")
    ).toBeVisible();
  });

  it("counts US dividends between a W-8BEN's expiry and its renewal as pre-treaty", () => {
    // Signed 2021: in effect until 31 Dec 2024. Renewed 1 Mar 2025.
    const p = portfolio([
      account(
        "usd",
        [
          dividend("01-02-2025", "AAA", 1, 20, { tax: 6, country: "USA" }),
          dividend("01-06-2025", "AAA", 1, 20, { tax: 2, country: "USA" }),
        ],
        "$",
        0,
        { w8ben: "10-06-2021", renewals: ["01-03-2025"] }
      ),
    ]);
    renderWithPortfolio(<TaxesPage />, { portfolio: p });
    const w8 = section(/^W-8BEN Treaty/);
    expect(within(w8).getByText(/stays in effect until/)).toHaveTextContent(
      "Valid until 31 Dec 2028. No form in effect from 01 Jan 2025 to 28 Feb 2025."
    );
    // $20 = RON 89.41 at the 2025 average, on each side of the gap.
    const row = within(within(w8).getAllByRole("row")[1]!);
    expect(row.getByText("2025")).toBeVisible();
    expect(row.getAllByText("RON 89.41")).toHaveLength(2); // pre and post gross
    expect(row.getByText("RON 26.82")).toBeVisible(); // 30% pre-treaty
    expect(row.getByText("RON 8.94")).toBeVisible(); // $2 withheld post-treaty
    expect(row.getByText("RON 17.88")).toBeVisible(); // saved: 20% of 89.41
  });

  it("hides the W-8BEN section when the treaty is not active", () => {
    const noTreaty = { ...samplePortfolio };
    delete noTreaty.w_8ben_activated_at;
    renderWithPortfolio(<TaxesPage />, { portfolio: noTreaty });
    expect(
      screen.queryByRole("heading", { name: /^W-8BEN Treaty/ })
    ).toBeNull();
    // The rest of the page still renders.
    expect(
      screen.getByRole("heading", { name: "Dividend Taxes" })
    ).toBeVisible();
  });

  it("credits tax withheld abroad against the Romanian dividend tax", () => {
    renderWithPortfolio(<TaxesPage />);
    const div = section(/^Dividend Taxes$/);
    // 2025 rate 10%, per country:
    // USA (AAA): $30 * 4.4705 = 134.115; Romanian tax 13.41, $3 withheld
    //   (13.41) fully credited -> 0 due.
    // Germany (BBB): €20 * 5.0415 = 100.83; Romanian tax 10.08, €0.5
    //   withheld (2.52) credited -> 7.56 due.
    expect(
      within(labelled(div, "Total dividend tax due in 2026")).getByText(
        "RON 7.56"
      )
    ).toBeVisible();
    const dues = within(div).getByText(/^Dividend Tax Dues for/).parentElement!;
    const germany = within(dues).getByText("Germany").parentElement!;
    expect(germany).toHaveTextContent("Romanian tax (10%): RON 10.08");
    expect(germany).toHaveTextContent("Credit: RON 2.52");
  });

  it("never credits more than the Romanian tax", () => {
    // 30% withheld (no W-8BEN) on a $30 dividend: credit capped at 10%.
    const p = portfolio([
      account("usd", [
        buy("01-01-2025", "AAA", 15, 100),
        dividend("15-03-2025", "AAA", 15, 2, { tax: 9, country: "USA" }),
      ]),
    ]);
    renderWithPortfolio(<TaxesPage />, { portfolio: p });
    const div = section(/^Dividend Taxes$/);
    expect(
      within(labelled(div, "Total dividend tax due in 2026")).getByText(
        "RON 0.00"
      )
    ).toBeVisible();
    expect(div).toHaveTextContent("Withheld abroad: RON 40.23"); // 9 * 4.4705
    expect(div).toHaveTextContent("Credit: RON 13.41");
  });

  // Regression: without a W-8BEN date, USA dividends were once counted both
  // as "pre W-8BEN" and as "no W-8BEN", doubling the tax (RON 26.82).
  it("taxes USA dividends once when no W-8BEN is on file", () => {
    const p = portfolio([
      account("usd", [
        buy("01-01-2025", "AAA", 15, 100),
        dividend("15-03-2025", "AAA", 15, 2, { country: "USA" }), // nothing withheld
      ]),
    ]);
    renderWithPortfolio(<TaxesPage />, { portfolio: p });
    const div = section(/^Dividend Taxes$/);
    // $30 * 4.4705 = 134.115 RON at 10% = 13.41 RON
    expect(
      within(labelled(div, "Total dividend tax due in 2026")).getByText(
        "RON 13.41"
      )
    ).toBeVisible();
  });

  it("computes the interest income tax", () => {
    renderWithPortfolio(<TaxesPage />);
    const int = section(/^Interest Income Taxes$/);
    // 10% of $10 = $1 > 0.5, so taxed: 10 * 4.4705 * 10% = 4.47 RON, and
    // the $1 withheld at source (4.47 RON) is credited -> nothing due.
    const summary = within(int).getByText(
      /^Interest Tax Summary for/
    ).parentElement!;
    const romania = within(summary).getByText("Romania").parentElement!;
    expect(romania).toHaveTextContent("Romanian tax (10%): RON 4.47");
    expect(romania).toHaveTextContent("Credit: RON 4.47");
    expect(
      within(labelled(int, "Interest tax due in 2026")).getByText("RON 0.00")
    ).toBeVisible();
    // ($10 - $1) * 4.4705 = 40.23 RON
    expect(
      within(
        labelled(int, "Net interest income (contributes to CASS base)")
      ).getByText("RON 40.23")
    ).toBeVisible();
  });

  it("charges the full rate on interest with nothing withheld, except small payments", () => {
    const p = portfolio([
      account(
        "eur",
        [
          interest("31-03-2025", 50, { currency: "€", country: "Poland" }),
          interest("30-06-2025", 4, { currency: "€", country: "Poland" }), // 0.4 tax: exempt
        ],
        "€"
      ),
    ]);
    renderWithPortfolio(<TaxesPage />, { portfolio: p });
    const int = section(/^Interest Income Taxes$/);
    // Only the €50 payment: 50 * 5.0415 * 10% = 25.21 RON (25.2075)
    expect(
      within(labelled(int, "Interest tax due in 2026")).getByText("RON 25.21")
    ).toBeVisible();
  });

  it("hides the interest section when there is no interest income", () => {
    renderWithPortfolio(<TaxesPage />, {
      portfolio: ronDividends(["01-06-2025", 100]),
    });
    expect(
      screen.queryByRole("heading", { name: "Interest Income Taxes" })
    ).toBeNull();
  });

  it("computes CASS from the previous year's income", () => {
    renderWithPortfolio(<TaxesPage />);
    const cass = section(/^CASS Tax Contribution$/);
    expect(
      within(cass).getByRole("combobox", { name: /Due for year/ })
    ).toHaveValue("2026");
    expect(
      within(labelled(cass, "Minimum wage (1 Jan 2025)")).getByText(
        "RON 4,050.00"
      )
    ).toBeVisible();
    // Dividends: $27 * 4.4705 + €19.5 * 5.0415 = 120.70 + 98.31 = 219.01
    expect(labelled(cass, "Net dividends 2025")).toHaveTextContent(
      "RON 219.01(2 payments)"
    );
    // Interest: $9 * 4.4705
    expect(labelled(cass, "Net interest 2025")).toHaveTextContent("RON 40.23");
    // Sells: $97 * 4.4705 (2025 average)
    expect(labelled(cass, "Profitable sell net 2025")).toHaveTextContent(
      "RON 433.64(1 sells)"
    );
    // 219.01275 + 40.2345 + 433.6385 = 692.89, under 6 * 4050 = 24,300
    expect(labelled(cass, "Total income (2025)")).toHaveTextContent(
      "RON 692.89"
    );
    expect(labelled(cass, "6 × minimum wage")).toHaveTextContent(
      "RON 24,300.00"
    );
    expect(
      within(cass).getByText("Under 6 × minimum wage — no CASS due")
    ).toBeVisible();
    expect(labelled(cass, "CASS tax due in 2026")).toHaveTextContent(
      "RON 0.00"
    );
  });

  it("uses the minimum wage in force on 1 January of the income year", async () => {
    vi.setSystemTime(new Date(2028, 2, 1));
    const user = userEvent.setup();
    // Income years 2024, 2026 and 2027 -> CASS due 2025, 2027 and 2028.
    renderWithPortfolio(<TaxesPage />, {
      portfolio: ronDividends(
        ["01-06-2024", 1000],
        ["01-06-2026", 30000],
        ["01-06-2027", 60000]
      ),
    });
    const cass = section(/^CASS Tax Contribution$/);
    const year = within(cass).getByRole("combobox", { name: /Due for year/ });
    expect(year).toHaveValue("2028"); // the current year

    // Income 2027: wage 4325 (raised 1 Jul 2026). 60,000 is between
    // 12 * 4325 = 51,900 and 24 * 4325 = 103,800 -> 10% of 51,900.
    expect(labelled(cass, "Minimum wage (1 Jan 2027)")).toHaveTextContent(
      "RON 4,325.00"
    );
    expect(
      within(cass).getByText("Between 12 and 24 × minimum wage")
    ).toBeVisible();
    expect(labelled(cass, "CASS tax due in 2028")).toHaveTextContent(
      "RON 5,190.00"
    );

    // Income 2026: still 4050 on 1 Jan 2026 (the July raise doesn't count).
    // 30,000 is between 6 * 4050 = 24,300 and 48,600 -> 10% of 24,300.
    await user.selectOptions(year, "2027");
    expect(labelled(cass, "Minimum wage (1 Jan 2026)")).toHaveTextContent(
      "RON 4,050.00"
    );
    expect(labelled(cass, "CASS tax due in 2027")).toHaveTextContent(
      "RON 2,430.00"
    );

    // Income 2024: 3300 on 1 Jan 2024 (the July 2024 raise doesn't count).
    // 1,000 is under 6 * 3300 = 19,800.
    await user.selectOptions(year, "2025");
    expect(labelled(cass, "Minimum wage (1 Jan 2024)")).toHaveTextContent(
      "RON 3,300.00"
    );
    expect(labelled(cass, "6 × minimum wage")).toHaveTextContent(
      "RON 19,800.00"
    );
    expect(labelled(cass, "CASS tax due in 2025")).toHaveTextContent(
      "RON 0.00"
    );
  });
});

describe("TaxesPage estimate notices", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("flags figures for a year whose BNR average is not final", () => {
    // Income in 2031 (due 2032): no tax rates and no BNR average recorded.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2032, 1, 1));
    const p = portfolio([
      account("usd", [
        buy("01-01-2031", "AAA", 1, 100),
        dividend("15-03-2031", "AAA", 1, 10, { country: "Germany" }),
      ]),
    ]);
    renderWithPortfolio(<TaxesPage />, { portfolio: p });
    const notice = within(section(/^Dividend Taxes$/)).getByRole("status");
    expect(notice).toHaveTextContent(
      "No 2031 tax rates configured; using 2026's rates."
    );
    expect(notice).toHaveTextContent("No BNR 2031 average for USD");
    // The rate shown is the fallback year's.
    expect(section(/^Dividend Taxes$/)).toHaveTextContent(
      "Applicable dividend tax rate: 16%"
    );
  });
});
