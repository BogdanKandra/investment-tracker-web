import { describe, expect, it } from "vitest";
import { getAssetClass } from "./assetClass";
import { buy, dividend } from "../test/fixtures";
import type { CurrencySymbol, Transaction } from "../types";

const cls = (
  symbol: string,
  currency: CurrencySymbol = "$",
  transactions: Transaction[] = [],
  name = symbol
) => getAssetClass({ symbol, name, currency, transactions });

describe("getAssetClass", () => {
  it("recognises crypto pairs", () => {
    expect(cls("BTC-EUR", "€")).toBe("Crypto");
  });

  it("recognises ETFs by name or symbol", () => {
    expect(cls("VWCE.DE", "€", [], "Vanguard FTSE All-World UCITS ETF")).toBe(
      "ETF"
    );
    expect(cls("SPYETF")).toBe("ETF");
  });

  it("classes stocks by country: explicit, ISIN, suffix, then currency", () => {
    expect(
      cls("AAA", "$", [buy("01-01-2024", "AAA", 1, 1, { country: "Ireland" })])
    ).toBe("International Stocks");
    expect(
      cls("AAA", "$", [buy("01-01-2024", "AAA", 1, 1, { isin: "DE0001" })])
    ).toBe("International Stocks");
    expect(cls("TLV.RO", "RON")).toBe("International Stocks");
    expect(cls("AAPL", "$")).toBe("US Stocks");
  });

  it("takes the country from any security transaction, e.g. a dividend", () => {
    expect(
      cls("AAA", "$", [
        buy("01-01-2024", "AAA", 1, 1),
        dividend("01-06-2024", "AAA", 1, 1, { country: "Netherlands" }),
      ])
    ).toBe("International Stocks");
  });

  it("keeps US symbols with a dot as US stocks", () => {
    expect(cls("BRK.B", "$")).toBe("US Stocks");
  });

  it("classes a non-dollar stock without metadata as international", () => {
    expect(cls("CCC", "€")).toBe("International Stocks");
  });
});
