import { describe, expect, it } from "vitest";
import {
  emptyForm,
  feeLabel,
  formFromRaw,
  rawFromForm,
  symbolDirectory,
  toFileDate,
  toInputDate,
  type TransactionFormValues,
} from "./formModel";
import type { RawPortfolio } from "../../data/rawPortfolio";

const base = (
  over: Partial<TransactionFormValues> = {}
): TransactionFormValues => ({
  ...emptyForm(
    { account_name: "a", cash: 0, currency: "$", transactions: [] },
    "Buy",
    new Date(2026, 10, 30)
  ),
  ...over,
});

describe("dates", () => {
  it("converts between the file and the date input", () => {
    expect(toInputDate("05-03-2026")).toBe("2026-03-05");
    expect(toFileDate("2026-03-05")).toBe("05-03-2026");
  });
});

describe("emptyForm", () => {
  it("defaults to today, the account and its currency", () => {
    const f = emptyForm(
      { account_name: "eur", cash: 0, currency: "€", transactions: [] },
      "Dividend",
      new Date(2026, 0, 9)
    );
    expect(f).toMatchObject({
      type: "Dividend",
      account: "eur",
      date: "2026-01-09",
      currency: "€",
      fee: "0",
    });
  });
});

describe("rawFromForm", () => {
  it("builds a Buy in the file's key order", () => {
    const { tx, errors } = rawFromForm(
      base({
        symbol: "aapl",
        name: "Apple",
        shares: "10",
        price: "172,50", // comma decimal separator
        fee: "1",
        country: "USA",
      })
    );
    expect(errors).toEqual({});
    expect(tx).toEqual({
      date: "30-11-2026",
      type: "Buy",
      symbol: "AAPL",
      name: "Apple",
      shares: 10,
      price: 172.5,
      currency: "$",
      fee: 1,
      note: "",
      country: "USA",
    });
    expect(Object.keys(tx!)).toEqual([
      "date",
      "type",
      "symbol",
      "name",
      "shares",
      "price",
      "currency",
      "fee",
      "note",
      "country",
    ]);
  });

  it("builds Interest with an amount and no security fields", () => {
    const { tx } = rawFromForm(
      base({
        type: "Interest",
        amount: "1.42",
        symbol: "IGNORED",
        note: " Free funds ",
      })
    );
    expect(tx).toEqual({
      date: "30-11-2026",
      type: "Interest",
      amount: 1.42,
      currency: "$",
      fee: 0,
      note: "Free funds",
    });
  });

  it("uses the symbol as name when none is given", () => {
    const { tx } = rawFromForm(
      base({ type: "Sell", symbol: "X", shares: "1", price: "2" })
    );
    expect(tx!.name).toBe("X");
  });

  it("reports every invalid field", () => {
    const { tx, errors } = rawFromForm(
      base({
        date: "2026-02-30",
        shares: "-1",
        price: "abc",
        fee: "-2",
        account: "",
      })
    );
    expect(tx).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(
      ["account", "date", "fee", "price", "shares", "symbol"].sort()
    );
    expect(errors.price).toBe("Price must be a number above zero.");
    expect(
      rawFromForm(
        base({ type: "Dividend", symbol: "X", shares: "1", price: "0" })
      ).errors.price
    ).toBe("Dividend per share must be a number above zero.");
    expect(
      rawFromForm(base({ type: "Interest", amount: "" })).errors.amount
    ).toBe("Amount must be a number above zero.");
  });

  it("keeps keys it doesn't know from the existing transaction", () => {
    const existing = {
      date: "01-01-2026",
      type: "Buy" as const,
      symbol: "X",
      name: "X",
      shares: 1,
      price: 1,
      currency: "$" as const,
      fee: 0,
      note: "",
      broker_ref: "abc-123",
    };
    const { tx } = rawFromForm(formFromRaw(existing, "a"), existing);
    expect(tx).toEqual(existing);
  });
});

describe("formFromRaw", () => {
  it("round-trips a dividend", () => {
    const raw = {
      date: "15-03-2025",
      type: "Dividend" as const,
      symbol: "AAA",
      name: "Alpha",
      shares: 15,
      price: 2,
      currency: "$" as const,
      fee: 3,
      note: "",
      country: "USA",
      isin: "US0000000001",
    };
    const f = formFromRaw(raw, "usd");
    expect(f).toMatchObject({
      account: "usd",
      date: "2025-03-15",
      shares: "15",
      fee: "3",
    });
    expect(rawFromForm(f, raw).tx).toEqual(raw);
  });
});

describe("feeLabel", () => {
  it("names the fee by type and account setting", () => {
    expect(feeLabel("Buy", undefined)).toBe("Commission");
    expect(feeLabel("Sell", undefined)).toBe("Tax withheld");
    expect(feeLabel("Dividend", "tax")).toBe("Tax withheld");
    expect(feeLabel("Dividend", "commission")).toBe("Broker commission");
    expect(feeLabel("Interest", "commission")).toBe("Tax withheld");
  });
});

describe("symbolDirectory", () => {
  it("keeps the latest details per symbol", () => {
    const p: RawPortfolio = {
      updated_at: "01-01-2026",
      target_asset_class_distribution: {},
      watchlist: [],
      accounts: [
        {
          account_name: "a",
          cash: 0,
          currency: "$",
          transactions: [
            {
              date: "01-01-2025",
              type: "Buy",
              symbol: "X",
              name: "Old",
              shares: 1,
              price: 1,
              currency: "$",
              fee: 0,
              note: "",
            },
            {
              date: "01-02-2025",
              type: "Buy",
              symbol: "X",
              name: "New",
              shares: 1,
              price: 1,
              currency: "$",
              fee: 0,
              note: "",
              country: "USA",
            },
            {
              date: "01-03-2025",
              type: "Interest",
              amount: 1,
              currency: "$",
              fee: 0,
              note: "",
            },
          ],
        },
      ],
    };
    expect([...symbolDirectory(p)]).toEqual([
      ["X", { name: "New", currency: "$", country: "USA" }],
    ]);
  });
});
