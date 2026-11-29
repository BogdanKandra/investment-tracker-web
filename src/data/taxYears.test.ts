import { describe, expect, it } from "vitest";
import { getTaxYear, TAX_YEARS } from "./taxYears";

describe("getTaxYear", () => {
  it("returns a configured year as is", () => {
    const r = getTaxYear(2026);
    expect(r).toEqual({
      year: 2026,
      rates: TAX_YEARS[2026],
      configuredYear: 2026,
      isFallback: false,
    });
    expect(r.rates.dividendRate).toBe(0.16);
    expect(r.rates.gainsAtSource).toEqual({
      underOneYear: 0.06,
      overOneYear: 0.03,
    });
  });

  it("uses the latest earlier year for a year not configured yet", () => {
    const r = getTaxYear(2028);
    expect(r.isFallback).toBe(true);
    expect(r.configuredYear).toBe(2026);
    expect(r.rates).toBe(TAX_YEARS[2026]);
  });

  it("uses the earliest year for years before the table", () => {
    const r = getTaxYear(2020);
    expect(r.isFallback).toBe(true);
    expect(r.configuredYear).toBe(2024);
  });

  it("has the rates confirmed by broker withholding", () => {
    expect(TAX_YEARS[2025]!.gainsAtSource).toEqual({
      underOneYear: 0.03,
      overOneYear: 0.01,
    });
    expect(TAX_YEARS[2024]!.dividendRate).toBe(0.08);
    expect(TAX_YEARS[2025]!.dividendRate).toBe(0.1);
  });
});
