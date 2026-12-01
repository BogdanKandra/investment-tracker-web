import { describe, expect, it } from "vitest";
import {
  computeCassTax,
  computeSellPnL,
  computeYearlyIncome,
  FIRST_CASS_INCOME_YEAR,
  getCassMinimumWage,
  getCountryFromSymbol,
  getMinimumWageAt,
  toRonAtYearlyRate,
  withheldTaxMismatch,
  computeTaxCredit,
  w8benPeriodsFor,
  w8benAllExpired,
  hasW8ben,
  isPostTreaty,
  describeW8benDates,
  w8benValidUntil,
  w8benValidity,
} from "./taxCalculator";
import { OFFICIAL_YEARLY_AVERAGES } from "./bnrRates";
import {
  account,
  buy,
  dividend,
  interest,
  makeRates,
  portfolio,
  sell,
} from "../test/fixtures";

const rates = makeRates(); // 1 $ = 4.5 RON, 1 € = 5 RON

describe("minimum wage history", () => {
  it("returns the wage in force on a date, including mid-year raises", () => {
    expect(getMinimumWageAt("2023-09-30")).toBeUndefined();
    expect(getMinimumWageAt("2023-10-01")).toBe(3300);
    expect(getMinimumWageAt("2024-06-30")).toBe(3300);
    expect(getMinimumWageAt("2024-07-01")).toBe(3700);
    expect(getMinimumWageAt("2025-01-01")).toBe(4050);
    expect(getMinimumWageAt("2026-06-30")).toBe(4050);
    expect(getMinimumWageAt("2026-07-01")).toBe(4325);
  });

  it("uses the wage in force on 1 January of the income year for CASS", () => {
    expect(getCassMinimumWage(2023)).toBeUndefined();
    expect(getCassMinimumWage(2024)).toBe(3300);
    expect(getCassMinimumWage(2025)).toBe(4050);
    expect(getCassMinimumWage(2026)).toBe(4050); // July raise ignored
    expect(getCassMinimumWage(2027)).toBe(4325);
  });

  it("starts CASS at the first year whose 1 January is covered", () => {
    expect(FIRST_CASS_INCOME_YEAR).toBe(2024);
  });
});

describe("computeCassTax", () => {
  const wage = 4000;

  it.each([
    [0, "below6", 0],
    [6 * wage - 0.01, "below6", 0],
    [6 * wage, "6to12", 0.1 * 6 * wage],
    [12 * wage - 0.01, "6to12", 0.1 * 6 * wage],
    [12 * wage, "12to24", 0.1 * 12 * wage],
    [24 * wage, "above24", 0.1 * 24 * wage],
    [1_000_000, "above24", 0.1 * 24 * wage],
  ])("income %d falls in %s with tax %d", (income, bracket, tax) => {
    const r = computeCassTax(income, wage, 0.1);
    expect(r.bracket).toBe(bracket);
    expect(r.tax).toBeCloseTo(tax, 6);
  });

  it("reports the bracket thresholds", () => {
    const r = computeCassTax(0, wage, 0.1);
    expect([r.sixWages, r.twelveWages, r.twentyFourWages]).toEqual([
      24000, 48000, 96000,
    ]);
  });
});

describe("computeSellPnL", () => {
  const accounts = [
    account("a", [
      buy("01-01-2024", "AAA", 10, 100),
      buy("01-02-2024", "AAA", 10, 200),
      sell("01-03-2024", "AAA", 15, 300, { tax: 10 }),
      buy("01-01-2025", "BBB", 4, 50, { currency: "€" }),
      sell("01-06-2025", "BBB", 4, 40, { currency: "€" }),
    ]),
    // Same symbol in another account must not consume account "a" lots.
    account("b", [
      buy("01-01-2024", "AAA", 1, 1000),
      sell("02-03-2024", "AAA", 1, 900),
    ]),
  ];
  const sells = computeSellPnL(accounts, rates);

  it("returns one record per sell, newest first", () => {
    expect(sells.map((s) => `${s.account}:${s.symbol}:${s.date}`)).toEqual([
      "a:BBB:01-06-2025",
      "b:AAA:02-03-2024",
      "a:AAA:01-03-2024",
    ]);
  });

  it("costs sells at average cost, with gross/net profit in the trade currency", () => {
    const s = sells.find((x) => x.account === "a" && x.symbol === "AAA")!;
    expect(s.costBasis).toBe(15 * 150); // average of 10 @ 100 and 10 @ 200
    expect(s.sellValue).toBe(15 * 300);
    expect(s.grossProfit).toBe(2250);
    expect(s.netProfit).toBe(2240);
    expect(s.year).toBe(2024);
  });

  it("keeps positions separate per account", () => {
    const s = sells.find((x) => x.account === "b")!;
    expect(s.costBasis).toBe(1000);
    expect(s.grossProfit).toBe(-100);
  });

  it("converts to RON at the BNR yearly average of the sell's year", () => {
    const s = sells.find((x) => x.symbol === "BBB")!;
    expect(s.currency).toBe("€");
    expect(s.grossProfit).toBe(-40);
    expect(s.grossProfitRon).toBeCloseTo(
      -40 * OFFICIAL_YEARLY_AVERAGES[2025]!.EUR!,
      6
    );
    const aaa = sells.find((x) => x.account === "a" && x.symbol === "AAA")!;
    expect(aaa.taxWithheldRon).toBeCloseTo(
      10 * OFFICIAL_YEARLY_AVERAGES[2024]!.USD!,
      6
    );
  });
});

describe("expected tax on sells", () => {
  // 2025 rates: 1% if held at least a year, 3% otherwise (TAX_YEARS).
  const sellsFor = (...txs: Parameters<typeof account>[1]) =>
    computeSellPnL([account("a", txs)], rates);

  it("applies the short-term rate to shares held under a year", () => {
    const [s] = sellsFor(
      buy("01-02-2025", "AAA", 10, 10),
      sell("01-06-2025", "AAA", 10, 20, { tax: 3 }) // gain 100, 3%
    );
    expect(s!.holdingPeriod).toBe("underOneYear");
    expect(s!.expectedTaxRate).toBe(0.03);
    expect(s!.expectedTaxWithheld).toBeCloseTo(3, 9);
    expect(withheldTaxMismatch(s!)).toBe(false);
  });

  it("applies the long-term rate and flags a wrong withholding", () => {
    const [s] = sellsFor(
      buy("01-02-2024", "AAA", 10, 10),
      sell("01-06-2025", "AAA", 10, 20, { tax: 3 }) // gain 100, expected 1%
    );
    expect(s!.holdingPeriod).toBe("overOneYear");
    expect(s!.expectedTaxWithheld).toBeCloseTo(1, 9);
    expect(withheldTaxMismatch(s!)).toBe(true);
  });

  it("tolerates small rounding differences", () => {
    const [s] = sellsFor(
      buy("01-02-2025", "AAA", 10, 10),
      sell("01-06-2025", "AAA", 10, 20, { tax: 3.4 }) // 3.4% vs 3%
    );
    expect(withheldTaxMismatch(s!)).toBe(false);
  });

  it("expects no tax on a loss and flags tax withheld on one", () => {
    // Results are newest first.
    const [taxedLoss, untaxedLoss] = sellsFor(
      buy("01-02-2025", "AAA", 2, 10),
      sell("01-05-2025", "AAA", 1, 5),
      sell("01-06-2025", "AAA", 1, 5, { tax: 0.1 })
    );
    expect(untaxedLoss!.expectedTaxWithheld).toBe(0);
    expect(withheldTaxMismatch(untaxedLoss!)).toBe(false);
    expect(withheldTaxMismatch(taxedLoss!)).toBe(true);
  });
});

describe("computeYearlyIncome", () => {
  const accounts = [
    account("a", [
      buy("01-01-2025", "AAA", 10, 100),
      dividend("15-03-2025", "AAA", 10, 2, { tax: 2 }), // net $18
      interest("31-12-2025", 50, { tax: 5, currency: "€" }), // net €45
      dividend("15-03-2024", "AAA", 10, 9), // other year, excluded
      sell("01-06-2025", "AAA", 5, 120, { tax: 1 }), // +100 gross, +99 net
      buy("01-01-2025", "LOS", 1, 100),
      sell("01-07-2025", "LOS", 1, 50), // loss: excluded
    ]),
  ];
  const sells = computeSellPnL(accounts, rates);

  it("uses the BNR yearly average rate when one is recorded", () => {
    const usd2025 = OFFICIAL_YEARLY_AVERAGES[2025]!.USD!;
    const eur2025 = OFFICIAL_YEARLY_AVERAGES[2025]!.EUR!;
    const r = computeYearlyIncome(accounts, sells, 2025, rates);
    expect(r.dividendsNetRon).toBeCloseTo(18 * usd2025, 6);
    expect(r.interestNetRon).toBeCloseTo(45 * eur2025, 6);
    expect(r.dividendCount).toBe(1);
    expect(r.interestCount).toBe(1);
  });

  it("counts only profitable sells, at the sell's RON value", () => {
    const r = computeYearlyIncome(accounts, sells, 2025, rates);
    expect(r.profitableSellCount).toBe(1);
    expect(r.sellsNetRon).toBeCloseTo(99 * OFFICIAL_YEARLY_AVERAGES[2025]!.USD!, 6);
    expect(r.totalRon).toBeCloseTo(
      r.dividendsNetRon + r.interestNetRon + r.sellsNetRon,
      6
    );
  });

  it("falls back to the live rate for years without a recorded average", () => {
    const acc = [account("a", [dividend("15-03-2030", "AAA", 1, 10)])];
    const r = computeYearlyIncome(acc, [], 2030, rates);
    expect(r.dividendsNetRon).toBeCloseTo(10 * 4.5, 6);
  });

  it("keeps RON amounts unchanged", () => {
    const acc = [
      account("a", [interest("01-02-2025", 100, { currency: "RON" })]),
    ];
    expect(computeYearlyIncome(acc, [], 2025, rates).interestNetRon).toBe(100);
  });
});

describe("getCountryFromSymbol", () => {
  it("prefers the explicit country, then ISIN, then suffix, then currency", () => {
    expect(getCountryFromSymbol("AAA", "$", "DE0001", "Ireland")).toBe(
      "Ireland"
    );
    expect(getCountryFromSymbol("AAA", "$", "DE0001")).toBe("Germany");
    expect(getCountryFromSymbol("TLV.RO", "RON")).toBe("Romania");
    expect(getCountryFromSymbol("MC.PA", "€")).toBe("France");
    expect(getCountryFromSymbol("SAP.DE", "€")).toBe("Germany");
    expect(getCountryFromSymbol("ASML.AS", "€")).toBe("Netherlands");
    expect(getCountryFromSymbol("AAPL", "$")).toBe("USA");
    expect(getCountryFromSymbol("NOVO", "DKK")).toBe("Other");
  });
});

describe("toRonAtYearlyRate", () => {
  it("uses the recorded yearly average, else the live rate", () => {
    const usd2025 = OFFICIAL_YEARLY_AVERAGES[2025]!.USD!;
    expect(toRonAtYearlyRate(10, "$", 2025, rates)).toBeCloseTo(10 * usd2025);
    expect(toRonAtYearlyRate(10, "$", 2030, rates)).toBeCloseTo(45);
    expect(toRonAtYearlyRate(10, "RON", 2025, rates)).toBe(10);
  });
});

describe("W-8BEN by account", () => {
  const withDefault = portfolio(
    [
      account("own", [], "$", 0, { w8ben: "01-01-2026" }),
      account("plain", []),
    ],
    { w_8ben_activated_at: "15-05-2023" }
  );

  it("uses the account's own forms, else the portfolio default", () => {
    const [own, plain] = withDefault.accounts;
    expect(w8benPeriodsFor(own!, withDefault)).toEqual([
      { signed: new Date(2026, 0, 1), validUntil: new Date(2029, 11, 31) },
    ]);
    expect(w8benPeriodsFor(plain!, withDefault)).toEqual([
      { signed: new Date(2023, 4, 15), validUntil: new Date(2026, 11, 31) },
    ]);
    const none = portfolio([account("x", [])]);
    expect(w8benPeriodsFor(none.accounts[0]!, none)).toEqual([]);
  });

  it("knows whether any W-8BEN is on file", () => {
    expect(hasW8ben(withDefault)).toBe(true);
    expect(hasW8ben(portfolio([account("x", [], "$", 0, { w8ben: "01-01-2026" })]))).toBe(true);
    expect(hasW8ben(portfolio([account("x", [])]))).toBe(false);
  });

  it("treats US dividends on or after the date as post-treaty, in any currency", () => {
    const forms = [{ signed: new Date(2026, 0, 1), validUntil: new Date(2029, 11, 31) }];
    const usInEur = dividend("02-01-2026", "X", 1, 1, { currency: "€", country: "USA" });
    expect(isPostTreaty(usInEur, forms)).toBe(true);
    expect(isPostTreaty(dividend("31-12-2025", "X", 1, 1, { country: "USA" }), forms)).toBe(false);
    expect(isPostTreaty(dividend("02-01-2026", "X", 1, 1, { country: "Germany" }), forms)).toBe(false);
    expect(isPostTreaty(usInEur, [])).toBe(false);
  });

  it("is pre-treaty between a form's expiry and its renewal, post-treaty again after", () => {
    // Signed 2022: in effect until 31 Dec 2025. Renewed 15 Mar 2026.
    const p = portfolio([
      account("x", [], "$", 0, { w8ben: "10-06-2022", renewals: ["15-03-2026"] }),
    ]);
    const forms = w8benPeriodsFor(p.accounts[0]!, p);
    const us = (date: string) => dividend(date, "X", 1, 1, { country: "USA" });
    expect(isPostTreaty(us("09-06-2022"), forms)).toBe(false); // before the first
    expect(isPostTreaty(us("31-12-2025"), forms)).toBe(true); // last valid day
    expect(isPostTreaty(us("01-01-2026"), forms)).toBe(false); // expired
    expect(isPostTreaty(us("14-03-2026"), forms)).toBe(false);
    expect(isPostTreaty(us("15-03-2026"), forms)).toBe(true); // renewed
    expect(isPostTreaty(us("31-12-2029"), forms)).toBe(true);
    expect(isPostTreaty(us("01-01-2030"), forms)).toBe(false);
  });

  it("uses the portfolio-wide renewals for accounts without their own form", () => {
    const p = portfolio([account("plain", [])], {
      w_8ben_activated_at: "10-06-2022",
      w_8ben_renewed_at: ["15-03-2026"],
    });
    expect(w8benPeriodsFor(p.accounts[0]!, p).map((f) => f.validUntil)).toEqual([
      new Date(2025, 11, 31),
      new Date(2029, 11, 31),
    ]);
  });

  it("describes the dates for display", () => {
    expect(describeW8benDates(withDefault)).toBe(
      "since 01 Jan 2026 (own), 15 May 2023 (other accounts)"
    );
    expect(
      describeW8benDates(portfolio([account("a", [])], { w_8ben_activated_at: "15-05-2023" }))
    ).toBe("since 15 May 2023");
  });
});

describe("W-8BEN validity", () => {
  it("lasts until the end of the third year after the year of signing", () => {
    expect(w8benValidUntil(new Date(2026, 0, 2))).toEqual(new Date(2029, 11, 31));
    expect(w8benValidUntil(new Date(2025, 11, 31))).toEqual(new Date(2028, 11, 31));
  });

  it("lists each form on file and whether it has run out", () => {
    const p = portfolio(
      [account("own", [], "$", 0, { w8ben: "02-01-2026" }), account("plain", [])],
      { w_8ben_activated_at: "15-05-2022" }
    );
    expect(w8benValidity(p, new Date(2026, 11, 1))).toEqual([
      { label: "own", validUntil: new Date(2029, 11, 31), expired: false, gaps: [] },
      { label: "other accounts", validUntil: new Date(2025, 11, 31), expired: true, gaps: [] },
    ]);
    // Still valid on its last day.
    expect(w8benValidity(p, new Date(2025, 11, 31))[1]!.expired).toBe(false);
    expect(w8benValidity(portfolio([account("x", [])]))).toEqual([]);
    expect(w8benAllExpired(p, new Date(2026, 11, 1))).toBe(false);
    expect(w8benAllExpired(p, new Date(2030, 0, 1))).toBe(true);
    expect(w8benAllExpired(portfolio([account("x", [])]))).toBe(false);
  });

  it("takes renewals into account and reports the gap before a late one", () => {
    const p = portfolio([
      account("x", [], "$", 0, {
        w8ben: "10-06-2022",
        renewals: ["15-03-2026", "01-06-2029"], // the second one is on time
      }),
    ]);
    expect(w8benValidity(p, new Date(2030, 0, 1))).toEqual([
      {
        label: "x",
        validUntil: new Date(2032, 11, 31),
        expired: false,
        gaps: [{ from: new Date(2026, 0, 1), to: new Date(2026, 2, 14) }],
      },
    ]);
  });
});

describe("computeTaxCredit", () => {
  // 2026 dividend rate: 16%.
  const rate = 0.16;

  it("owes nothing when more than the Romanian tax was withheld abroad", () => {
    // France 25%: credit capped at the Romanian 16%.
    const r = computeTaxCredit([{ country: "France", grossRon: 100, withheldRon: 25 }], rate);
    expect(r.lines[0]).toEqual({
      country: "France",
      grossRon: 100,
      withheldRon: 25,
      romanianTaxRon: 16,
      creditRon: 16,
      dueRon: 0,
    });
  });

  it("owes the difference when less was withheld", () => {
    // US after W-8BEN: 10% withheld, 16% - 10% = 6% due.
    const r = computeTaxCredit([{ country: "USA", grossRon: 100, withheldRon: 10 }], rate);
    expect(r.dueRon).toBeCloseTo(6, 9);
  });

  it("owes the full rate when nothing was withheld", () => {
    const r = computeTaxCredit([{ country: "USA", grossRon: 50, withheldRon: 0 }], rate);
    expect(r.dueRon).toBeCloseTo(8, 9);
  });

  it("offsets payments within a country, but not across countries", () => {
    const r = computeTaxCredit(
      [
        { country: "France", grossRon: 100, withheldRon: 25 }, // over by 9
        { country: "France", grossRon: 100, withheldRon: 4.6 }, // under by 11.4
        { country: "Germany", grossRon: 50, withheldRon: 0 }, // 8 due
      ],
      rate
    );
    const fr = r.lines.find((l) => l.country === "France")!;
    // France: 32 tax, 29.6 withheld -> 2.4 due (the 9 over-withheld helps)
    expect(fr.dueRon).toBeCloseTo(2.4, 9);
    // Germany can't use France's excess.
    expect(r.lines.find((l) => l.country === "Germany")!.dueRon).toBeCloseTo(8, 9);
    expect(r.dueRon).toBeCloseTo(10.4, 9);
    expect(r.romanianTaxRon).toBeCloseTo(40, 9);
    expect(r.creditRon).toBeCloseTo(29.6, 9);
  });

  it("lists countries by gross, largest first, and handles no income", () => {
    const r = computeTaxCredit(
      [
        { country: "A", grossRon: 10, withheldRon: 0 },
        { country: "B", grossRon: 30, withheldRon: 0 },
      ],
      rate
    );
    expect(r.lines.map((l) => l.country)).toEqual(["B", "A"]);
    expect(computeTaxCredit([], rate)).toEqual({
      lines: [],
      romanianTaxRon: 0,
      creditRon: 0,
      dueRon: 0,
    });
  });
});

describe("computeTaxCredit per payment", () => {
  // Romanian interest at 10%: one payer withheld too much, another nothing.
  const rows = [
    { country: "Romania", grossRon: 100, withheldRon: 13 }, // 3 over
    { country: "Romania", grossRon: 63.41, withheldRon: 0 }, // 6.341 missing
  ];

  it("doesn't let one payment's excess cover another's missing tax", () => {
    const r = computeTaxCredit(rows, 0.1, { perPayment: (c) => c === "Romania" });
    expect(r.lines[0]).toMatchObject({ country: "Romania", grossRon: 163.41, withheldRon: 13 });
    expect(r.creditRon).toBeCloseTo(10, 9); // capped per payment: 10 + 0
    expect(r.dueRon).toBeCloseTo(6.341, 9);
  });

  it("offsets within the country when not per payment", () => {
    const r = computeTaxCredit(rows, 0.1);
    expect(r.dueRon).toBeCloseTo(16.341 - 13, 9);
  });

  it("only applies to the chosen countries", () => {
    const r = computeTaxCredit(
      [...rows, { country: "Poland", grossRon: 100, withheldRon: 15 }, { country: "Poland", grossRon: 100, withheldRon: 0 }],
      0.1,
      { perPayment: (c) => c === "Romania" }
    );
    expect(r.lines.find((l) => l.country === "Poland")!.dueRon).toBeCloseTo(5, 9); // 20 - 15
  });
});
