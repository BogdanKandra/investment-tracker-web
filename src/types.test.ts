import { describe, expect, it } from "vitest";
import {
  dividendNet,
  isSecurityTransaction,
  transactionCharges,
} from "./types";
import { buy, dividend, interest, sell } from "./test/fixtures";

describe("transaction helpers", () => {
  it("reports commission for buys and withheld tax for everything else", () => {
    expect(
      transactionCharges(buy("01-01-2024", "A", 1, 1, { commission: 2 }))
    ).toEqual({ commission: 2, taxWithheld: 0 });
    expect(
      transactionCharges(sell("01-01-2024", "A", 1, 1, { tax: 3 }))
    ).toEqual({ commission: 0, taxWithheld: 3 });
    expect(
      transactionCharges(dividend("01-01-2024", "A", 1, 1, { tax: 4 }))
    ).toEqual({ commission: 0, taxWithheld: 4 });
    expect(transactionCharges(interest("01-01-2024", 1, { tax: 5 }))).toEqual({
      commission: 0,
      taxWithheld: 5,
    });
  });

  it("tells security transactions from interest", () => {
    expect(isSecurityTransaction(buy("01-01-2024", "A", 1, 1))).toBe(true);
    expect(isSecurityTransaction(interest("01-01-2024", 1))).toBe(false);
  });
});

describe("dividend helpers", () => {
  it("reports both tax and commission on a dividend", () => {
    expect(
      transactionCharges(
        dividend("01-01-2024", "A", 1, 10, { tax: 1, commission: 0.2 })
      )
    ).toEqual({ commission: 0.2, taxWithheld: 1 });
  });

  it("nets a dividend of tax and commission", () => {
    expect(
      dividendNet(
        dividend("01-01-2024", "A", 10, 2, { tax: 3, commission: 0.5 })
      )
    ).toBe(16.5);
  });
});
