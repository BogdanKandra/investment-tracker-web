import { describe, expect, it, vi } from "vitest";
import { parseBnrYearlyXml } from "./bnrXml";
import { getYearlyAverageRate, yearlyRateIssues } from "./bnrRates";

// Fixed averages so these tests don't change when the script is re-run.
vi.mock("./bnrYearlyAverages.json", () => ({
  default: {
    "2024": {
      rates: { USD: 4.5975, EUR: 4.9746, DKK: 0.6669 },
      days: 252,
      lastDate: "2024-12-31",
      complete: true,
      source: "test",
    },
    "2030": {
      rates: { USD: 5, EUR: 5.5, DKK: 0.7 },
      days: 250,
      lastDate: "2030-12-31",
      complete: true,
      source: "test",
    },
    "2031": {
      rates: { USD: 5.1, EUR: 5.6, DKK: 0.71 },
      days: 100,
      lastDate: "2031-05-20",
      complete: false,
      source: "test",
    },
  },
}));

const XML = `<?xml version="1.0" encoding="utf-8"?>
<DataSet xmlns="http://www.bnr.ro/xsd">
  <Body>
    <Subject>Reference rates</Subject>
    <Cube date="2024-01-03">
      <Rate currency="EUR">4.9700</Rate>
      <Rate currency="HUF" multiplier="100">1.3000</Rate>
      <Rate currency="USD">4.5000</Rate>
    </Cube>
    <Cube date="2024-01-04">
      <Rate currency="EUR">4.9800</Rate>
      <Rate currency="HUF" multiplier="100">1.3200</Rate>
      <Rate currency="USD">4.6000</Rate>
    </Cube>
  </Body>
</DataSet>`;

describe("parseBnrYearlyXml", () => {
  it("averages the daily rates of the requested currencies", () => {
    const r = parseBnrYearlyXml(XML, ["USD", "EUR"]);
    expect(r.days).toBe(2);
    expect(r.lastDate).toBe("2024-01-04");
    expect(r.averages.USD).toBeCloseTo(4.55, 9);
    expect(r.averages.EUR).toBeCloseTo(4.975, 9);
    expect(r.averages).not.toHaveProperty("HUF");
  });

  it("converts rates quoted per multiple units to one unit", () => {
    const r = parseBnrYearlyXml(XML, ["HUF"]);
    expect(r.averages.HUF).toBeCloseTo(0.0131, 9); // (1.30 + 1.32) / 2 / 100
  });

  it("reports an empty file", () => {
    expect(parseBnrYearlyXml("<DataSet/>", ["USD"])).toEqual({
      days: 0,
      lastDate: null,
      averages: {},
    });
  });
});

describe("getYearlyAverageRate", () => {
  it("prefers BNR's published figure over the computed average", () => {
    expect(getYearlyAverageRate("$", 2024)).toEqual({
      rate: 4.5984,
      quality: "official",
    });
  });

  it("uses the computed average when no published figure is entered", () => {
    expect(getYearlyAverageRate("€", 2030)).toEqual({
      rate: 5.5,
      quality: "complete",
    });
  });

  it("marks the current year's average as year-to-date", () => {
    expect(getYearlyAverageRate("DKK", 2031)).toEqual({
      rate: 0.71,
      quality: "year-to-date",
      through: "2031-05-20",
    });
  });

  it("returns undefined for years without data, and 1 for RON", () => {
    expect(getYearlyAverageRate("$", 2032)).toBeUndefined();
    expect(getYearlyAverageRate("RON", 2032)).toEqual({
      rate: 1,
      quality: "official",
    });
  });
});

describe("yearlyRateIssues", () => {
  it("lists missing and year-to-date currencies, ignoring RON and duplicates", () => {
    expect(yearlyRateIssues(2031, ["$", "$", "RON", "€"])).toEqual({
      missing: [],
      yearToDate: ["$", "€"],
      through: "2031-05-20",
    });
    expect(yearlyRateIssues(2032, ["€", "RON"])).toEqual({
      missing: ["€"],
      yearToDate: [],
      through: null,
    });
    expect(yearlyRateIssues(2030, ["$"])).toEqual({
      missing: [],
      yearToDate: [],
      through: null,
    });
  });
});
