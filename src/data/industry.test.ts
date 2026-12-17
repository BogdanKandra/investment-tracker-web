import { describe, expect, it } from "vitest";
import {
  baseSymbol,
  classificationOf,
  classificationsBySymbol,
  classifyFromSearch,
  CRYPTO_LABEL,
  defaultClassification,
  ETF_LABEL,
  isEtf,
  UNCLASSIFIED,
} from "./industry";
import { account, buy, dividend, sell } from "../test/fixtures";

const search = (...quotes: object[]) => ({ count: quotes.length, quotes });

describe("isEtf", () => {
  it("recognises ETFs by name or a ticker ending in ETF", () => {
    expect(isEtf("SPY", "SPDR S&P 500 ETF")).toBe(true);
    expect(isEtf("VWCE.DE", "Vanguard FTSE All-World UCITS ETF")).toBe(true);
    expect(isEtf("TVBETETF.RO", "BET Patria")).toBe(true);
  });

  it("does not take a name that merely contains the letters for one", () => {
    expect(isEtf("NFLX", "Netflix")).toBe(false);
  });
});

describe("defaultClassification", () => {
  it("gives crypto and ETFs fixed labels, and nothing to stocks", () => {
    expect(defaultClassification("BTC-EUR", "Bitcoin")).toEqual({
      sector: CRYPTO_LABEL,
      industry: CRYPTO_LABEL,
    });
    expect(defaultClassification("QQQ", "Invesco QQQ ETF")).toEqual({
      sector: ETF_LABEL,
      industry: ETF_LABEL,
    });
    expect(defaultClassification("AAPL", "Apple")).toBeNull();
  });
});

describe("baseSymbol", () => {
  it("strips a suffix after the exchange, e.g. subscription rights", () => {
    expect(baseSymbol("ETL.PA-DPS")).toBe("ETL.PA");
    expect(baseSymbol("ETL.PA")).toBeNull();
    expect(baseSymbol("BTC-EUR")).toBeNull();
    expect(baseSymbol("NOVO-B.CO")).toBeNull();
  });
});

describe("classifyFromSearch", () => {
  it("reads a stock's sector, industry and name", () => {
    const json = search({
      symbol: "AAPL",
      quoteType: "EQUITY",
      longname: "Apple Inc.",
      sector: "Technology",
      industry: "Consumer Electronics",
    });
    expect(classifyFromSearch(json, "aapl")).toEqual({
      sector: "Technology",
      industry: "Consumer Electronics",
      name: "Apple Inc.",
    });
  });

  it("uses the quote with exactly that symbol", () => {
    const json = search(
      { symbol: "AAPL.MX", quoteType: "EQUITY", sector: "X", industry: "Y" },
      { symbol: "AAPL", quoteType: "EQUITY", sector: "Technology", industry: "Consumer Electronics" }
    );
    expect(classifyFromSearch(json, "AAPL")?.sector).toBe("Technology");
    expect(classifyFromSearch(json, "MSFT")).toBeNull();
  });

  it("labels ETFs and crypto, whatever Yahoo says about their sector", () => {
    expect(
      classifyFromSearch(search({ symbol: "SPY", quoteType: "ETF" }), "SPY")
    ).toMatchObject({ sector: ETF_LABEL, industry: ETF_LABEL });
    expect(
      classifyFromSearch(
        search({ symbol: "BTC-EUR", quoteType: "CRYPTOCURRENCY" }),
        "BTC-EUR"
      )
    ).toMatchObject({ sector: CRYPTO_LABEL, industry: CRYPTO_LABEL });
  });

  it("gives up on a stock without both fields, or a malformed response", () => {
    expect(
      classifyFromSearch(
        search({ symbol: "X", quoteType: "EQUITY", sector: "Technology" }),
        "X"
      )
    ).toBeNull();
    expect(classifyFromSearch({}, "X")).toBeNull();
    expect(classifyFromSearch(null, "X")).toBeNull();
  });
});

describe("classificationOf", () => {
  it("takes the latest Buy's classification, whatever the order", () => {
    const transactions = [
      buy("01-06-2025", "A", 1, 1, { sector: "New", industry: "N" }),
      buy("01-01-2025", "A", 1, 1, { sector: "Old", industry: "O" }),
      sell("01-07-2025", "A", 1, 1),
      dividend("01-08-2025", "A", 1, 1),
    ];
    expect(classificationOf({ transactions })).toEqual({
      sector: "New",
      industry: "N",
    });
  });

  it("falls back to Unclassified without a Buy", () => {
    expect(
      classificationOf({ transactions: [sell("01-01-2025", "A", 1, 1)] })
    ).toEqual({ sector: UNCLASSIFIED, industry: UNCLASSIFIED });
  });
});

describe("classificationsBySymbol", () => {
  it("maps each bought symbol across accounts to its latest classification", () => {
    const map = classificationsBySymbol([
      account("a", [
        buy("01-01-2025", "A", 1, 1, { sector: "Old", industry: "O" }),
      ]),
      account("b", [
        buy("01-02-2025", "A", 1, 1, { sector: "New", industry: "N" }),
        buy("01-02-2025", "B", 1, 1, { sector: "S", industry: "I" }),
      ]),
    ]);
    expect(Object.fromEntries(map)).toEqual({
      A: { sector: "New", industry: "N" },
      B: { sector: "S", industry: "I" },
    });
  });
});
