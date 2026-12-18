import { describe, expect, it } from "vitest";
import {
  classificationOptions,
  emptyForm,
  feeLabel,
  formFromRaw,
  formTypeOf,
  interestCountry,
  isBonusShares,
  rawFromForm,
  noteOptions,
  suggestNote,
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
  sector: "Technology",
  industry: "Consumer Electronics",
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
      sector: "Technology",
      industry: "Consumer Electronics",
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
      "sector",
      "industry",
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
      sector: "Technology",
      industry: "Software—Application",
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

  it("keeps the latest Buy's classification past later Sells", () => {
    const tx = (type: "Buy" | "Sell", extra = {}) => ({
      date: "01-01-2025",
      type,
      symbol: "X",
      name: "X",
      shares: 1,
      price: 1,
      currency: "$" as const,
      fee: 0,
      note: "",
      ...extra,
    });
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
            tx("Buy", { sector: "Technology", industry: "Semiconductors" }),
            tx("Sell"),
          ],
        },
      ],
    };
    expect(symbolDirectory(p).get("X")).toMatchObject({
      sector: "Technology",
      industry: "Semiconductors",
    });
  });
});

describe("classificationOptions", () => {
  it("lists the sectors used, and the industries of each", () => {
    const buyTx = (symbol: string, sector: string, industry: string) => ({
      date: "01-01-2025",
      type: "Buy" as const,
      symbol,
      name: symbol,
      shares: 1,
      price: 1,
      currency: "$" as const,
      fee: 0,
      note: "",
      sector,
      industry,
    });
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
            buyTx("B", "Technology", "Software"),
            buyTx("A", "Technology", "Semiconductors"),
            buyTx("C", "Energy", "Uranium"),
            buyTx("D", "Technology", "Software"),
          ],
        },
      ],
    };
    const { sectors, industries } = classificationOptions(p);
    expect(sectors).toEqual(["Energy", "Technology"]);
    expect(industries.get("Technology")).toEqual([
      "Semiconductors",
      "Software",
    ]);
  });
});

describe("rawFromForm classification", () => {
  it("requires a sector and an industry on buys and bonus shares", () => {
    for (const type of ["Buy", "Bonus"] as const) {
      const { errors } = rawFromForm(
        base({
          type,
          symbol: "X",
          shares: "1",
          price: "1",
          sector: " ",
          industry: "",
        })
      );
      expect(errors).toMatchObject({
        sector: "Sector is required.",
        industry: "Industry is required.",
      });
    }
  });

  it("leaves them out of other types, even when switched from a Buy", () => {
    const { tx, errors } = rawFromForm(
      base({ type: "Sell", symbol: "X", shares: "1", price: "1" }),
      {
        date: "01-01-2025",
        type: "Buy",
        symbol: "X",
        name: "X",
        shares: 1,
        price: 1,
        currency: "$",
        fee: 0,
        note: "",
        sector: "Technology",
        industry: "Software",
      }
    );
    expect(errors).toEqual({});
    expect(tx).not.toHaveProperty("sector");
    expect(tx).not.toHaveProperty("industry");
  });
});

describe("suggestNote", () => {
  const tx = (
    date: string,
    type: "Buy" | "Sell",
    symbol: string,
    shares: number
  ) => ({
    date,
    type,
    symbol,
    name: symbol,
    shares,
    price: 1,
    currency: "$" as const,
    fee: 0,
    note: "",
  });
  const p: RawPortfolio = {
    updated_at: "01-01-2026",
    target_asset_class_distribution: {},
    watchlist: [],
    accounts: [
      {
        account_name: "xtb",
        cash: 0,
        currency: "$",
        transactions: [
          tx("01-01-2025", "Buy", "AAA", 10),
          tx("01-06-2025", "Sell", "AAA", 4),
          {
            date: "31-01-2025",
            type: "Interest",
            amount: 1,
            currency: "$",
            fee: 0,
            note: "Free Funds Interest",
          },
        ],
      },
      {
        account_name: "savings",
        cash: 0,
        currency: "RON",
        transactions: [
          {
            date: "31-01-2025",
            type: "Interest",
            amount: 1,
            currency: "RON",
            fee: 0,
            note: "Deposit Interest",
          },
          {
            date: "28-02-2025",
            type: "Interest",
            amount: 1,
            currency: "RON",
            fee: 0,
            note: "Savings Account Interest",
          },
        ],
      },
      { account_name: "new", cash: 0, currency: "€", transactions: [] },
    ],
  };
  const form = (
    over: Partial<TransactionFormValues>
  ): TransactionFormValues => ({
    ...emptyForm(p.accounts[0], "Buy", new Date(2026, 0, 1)),
    ...over,
  });

  it("marks a Buy as Accumulation when the account already holds the symbol", () => {
    expect(suggestNote(p, form({ symbol: "aaa" }))).toBe("Accumulation");
    expect(suggestNote(p, form({ symbol: "BBB" }))).toBe("Initiation");
    expect(suggestNote(p, form({ symbol: "AAA", account: "new" }))).toBe(
      "Initiation"
    );
    // Before the first purchase, nothing was held yet.
    expect(suggestNote(p, form({ symbol: "AAA", date: "2024-12-31" }))).toBe(
      "Initiation"
    );
  });

  it("marks a Sell as Total Sell when it sells everything held", () => {
    // 10 bought, 4 sold: 6 left.
    expect(
      suggestNote(p, form({ type: "Sell", symbol: "AAA", shares: "6" }))
    ).toBe("Total Sell");
    expect(
      suggestNote(p, form({ type: "Sell", symbol: "AAA", shares: "2" }))
    ).toBe("Partial Sell");
    expect(
      suggestNote(p, form({ type: "Sell", symbol: "AAA", shares: "" }))
    ).toBe("Partial Sell");
    // Before the June sell, 10 were held.
    expect(
      suggestNote(
        p,
        form({ type: "Sell", symbol: "AAA", shares: "10", date: "2025-03-01" })
      )
    ).toBe("Total Sell");
  });

  it("doesn't count the transaction being edited", () => {
    // Editing the only Buy: without it nothing is held, so it's the Initiation.
    expect(
      suggestNote(p, form({ symbol: "AAA", date: "2025-01-01" }), {
        account: "xtb",
        index: 0,
      })
    ).toBe("Initiation");
    // Editing the Sell of 4: 10 held without it.
    expect(
      suggestNote(p, form({ type: "Sell", symbol: "AAA", shares: "10" }), {
        account: "xtb",
        index: 1,
      })
    ).toBe("Total Sell");
  });

  it("leaves dividends empty", () => {
    expect(suggestNote(p, form({ type: "Dividend", symbol: "AAA" }))).toBe("");
  });

  it("reuses the account's latest interest note, else Free Funds Interest", () => {
    expect(suggestNote(p, form({ type: "Interest", account: "savings" }))).toBe(
      "Savings Account Interest"
    );
    expect(suggestNote(p, form({ type: "Interest", account: "xtb" }))).toBe(
      "Free Funds Interest"
    );
    expect(suggestNote(p, form({ type: "Interest", account: "new" }))).toBe(
      "Free Funds Interest"
    );
  });
});

describe("noteOptions", () => {
  it("lists notes used with a type, most frequent first", () => {
    const p: RawPortfolio = {
      updated_at: "01-01-2026",
      target_asset_class_distribution: {},
      watchlist: [],
      accounts: [
        {
          account_name: "a",
          cash: 0,
          currency: "$",
          transactions: ["Initiation", "Accumulation", "Accumulation", ""].map(
            (note) => ({
              date: "01-01-2025",
              type: "Buy" as const,
              symbol: "X",
              name: "X",
              shares: 1,
              price: 1,
              currency: "$" as const,
              fee: 0,
              note,
            })
          ),
        },
      ],
    };
    expect(noteOptions(p, "Buy")).toEqual(["Accumulation", "Initiation"]);
    expect(noteOptions(p, "Sell")).toEqual([]);
  });
});

describe("bonus shares", () => {
  it("stores bonus shares as a Buy at price 0 without fee", () => {
    const { tx, errors } = rawFromForm(
      base({
        type: "Bonus",
        symbol: "TLV.RO",
        name: "Banca Transilvania",
        shares: "32",
        price: "",
        fee: "5",
        currency: "RON",
        note: "Bonus Shares",
      })
    );
    expect(errors).toEqual({});
    expect(tx).toEqual({
      date: "30-11-2026",
      type: "Buy",
      symbol: "TLV.RO",
      name: "Banca Transilvania",
      shares: 32,
      price: 0,
      currency: "RON",
      fee: 0,
      note: "Bonus Shares",
      sector: "Technology",
      industry: "Consumer Electronics",
    });
  });

  it("reads a price-0 Buy back as bonus shares, and suggests its note", () => {
    const raw = rawFromForm(
      base({ type: "Bonus", symbol: "X", shares: "3" })
    ).tx!;
    expect(isBonusShares(raw)).toBe(true);
    expect(formFromRaw(raw, "a").type).toBe("Bonus");
    expect(formTypeOf(raw)).toBe("Bonus");
    expect(
      suggestNote(
        {
          updated_at: "",
          target_asset_class_distribution: {},
          watchlist: [],
          accounts: [],
        },
        base({ type: "Bonus" })
      )
    ).toBe("Bonus Shares");
  });

  it("still requires a symbol and a share count", () => {
    const { errors } = rawFromForm(base({ type: "Bonus" }));
    expect(Object.keys(errors).sort()).toEqual(["shares", "symbol"]);
  });
});

describe("interestCountry", () => {
  const interest = (date: string, country?: string) => ({
    date,
    type: "Interest" as const,
    amount: 1,
    currency: "RON" as const,
    fee: 0,
    note: "",
    ...(country !== undefined && { country }),
  });
  const p: RawPortfolio = {
    updated_at: "01-01-2026",
    target_asset_class_distribution: {},
    watchlist: [],
    accounts: [
      {
        account_name: "a",
        cash: 0,
        currency: "RON",
        transactions: [
          interest("31-01-2026", "Romania"),
          interest("28-02-2026", "USA"),
          interest("31-03-2026"),
        ],
      },
      { account_name: "b", cash: 0, currency: "RON", transactions: [] },
    ],
  };

  it("takes the account's latest interest payment that has a country", () => {
    expect(interestCountry(p, "a")).toBe("USA");
    expect(interestCountry(p, "b")).toBe("");
    expect(interestCountry(p, "missing")).toBe("");
  });

  it("leaves out the transaction being edited", () => {
    expect(interestCountry(p, "a", { account: "a", index: 1 })).toBe("Romania");
  });
});
