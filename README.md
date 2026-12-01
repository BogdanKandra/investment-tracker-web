# investment-tracker-web

A personal investment tracker that runs locally in the browser. It reads your
portfolio from a JSON file and shows holdings, transactions, dividends,
performance against benchmarks, a watchlist, and Romanian tax estimates
(dividend tax, interest tax, CASS).

There is no separate backend or database. The portfolio is a JSON file, read
and saved through a small API in the Vite dev server (and bundled into static
builds, read-only). Live prices come from Yahoo Finance through the same
server's proxy, and exchange rates from a public API.

## Getting started

Requires Node.js 20 or later (developed on Node 24).

```sh
npm install
npm run dev        # http://localhost:5173
```

Without your own data the app shows `data/portfolio_test.json`. To use your
own, create `data/portfolio.json` in the same format (see below), or start
adding data on the **Manage Data** page, which creates it on the first save.
That file is gitignored, so it never gets committed.

## Editing your portfolio

The **Manage Data** page (`/manage`) adds, edits and deletes transactions of
every type (Buy, Sell, Dividend, Interest), and edits account settings (cash,
currency, W-8BEN date, dividend fee meaning), adds accounts, and deletes
accounts that have no transactions.

- **Each change is saved immediately** to `data/portfolio.json` through the
  dev server's `/api/portfolio` endpoint (`vite/portfolioApi.ts`). It only
  exists in `npm run dev` and `npm run preview`; in a static build the page is
  read-only. Demo builds never use it.
- Before writing, the change is validated with the same checks used when
  loading. If it would make the file invalid, nothing is saved and the page
  lists the problems.
- The previous file is copied to `data/backups/` (the last 20 are kept,
  gitignored). To undo a change, copy a backup back over `portfolio.json`.
- If `portfolio.json` changed on disk since the page loaded it (for example,
  you edited it by hand), the save is refused. Reload the page and try again.
- Saving sets `updated_at` to today. Cash balances are never changed by
  transactions; update them in the account settings.
- In dev, the app reads the file through the API, so after editing the JSON
  by hand, reload the page to see the change.
- Saved files use the same layout as before (4-space indent, the file's line
  endings). The first save writes numbers in their shortest form (`1.50`
  becomes `1.5`); the values don't change.

## Scripts

| Script                              | What it does                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| `npm run dev`                       | Dev server with hot reload and the Yahoo proxy                                                   |
| `npm run build`                     | Type-check, then production build into `dist/`                                                   |
| `npm run build:demo`                | Same, but with only the test portfolio (see [Privacy](#privacy))                                 |
| `npm run preview`                   | Serve `dist/` locally, with the Yahoo proxy                                                      |
| `npm test`                          | Run the test suite once (`test:watch` to keep it running, `test:coverage` for a coverage report) |
| `npm run lint`                      | ESLint                                                                                           |
| `npm run format` / `format:check`   | Prettier: rewrite / verify formatting                                                            |
| `npm run check`                     | All gates in order: types, lint, format, tests, build                                            |
| `npm run populate-countries [file]` | Fill in missing `country` fields via the OpenFIGI API                                            |
| `npm run update-bnr-rates [years]`  | Download BNR daily rates and store yearly averages (default: last year and this year)            |

On Windows, run the tests from PowerShell, cmd or the VS Code terminal. In
Git Bash, Vitest fails with "failed to find the current suite" if the working
directory looks like `/c/Users/...`; `cd "C:/Users/..."` first.

## The portfolio file

```jsonc
{
  "updated_at": "05-06-2026", // shown in the header
  "w_8ben_activated_at": "15-05-2023", // optional default; see the account setting below
  "target_asset_class_distribution": { "US Stocks": 50, "ETF": 30, "Cash": 20 },
  "accounts": [
    {
      "account_name": "broker_usd",
      "cash": 2840.5,
      "currency": "$", // "$", "€", "RON" or "DKK"
      "w_8ben_activated_at": "02-01-2026", // optional: this broker's W-8BEN date
      "w_8ben_renewed_at": ["15-11-2029"], // optional: later forms that renewed it
      "dividend_fee": "tax", // optional: "tax" (default) or "commission"
      "transactions": [
        {
          "date": "15-02-2022",
          "type": "Buy",
          "symbol": "AAPL",
          "name": "Apple",
          "shares": 10,
          "price": 172.5,
          "currency": "$",
          "fee": 1,
          "note": "",
          "country": "USA",
        },
        {
          "date": "20-01-2022",
          "type": "Interest",
          "amount": 1.42,
          "currency": "$",
          "fee": 0,
          "note": "Free Funds Interest",
          "country": "Romania",
        },
      ],
    },
  ],
  "watchlist": [{ "symbol": "MSFT", "currency": "$", "note": "" }],
}
```

- Dates are always `DD-MM-YYYY`.
- `Buy`, `Sell` and `Dividend` need `symbol`, `name`, `shares` and `price`. For
  a dividend, `shares` is the number of shares held and `price` the dividend
  per share. `Interest` needs `amount` instead.
- `fee` means something different per type, and the app names it accordingly:
  - **Buy**: the broker's commission (paid on top of `shares × price`).
  - **Sell, Dividend, Interest**: the tax withheld at source.
  - **Dividend in an account with `"dividend_fee": "commission"`**: the
    broker's charge on the payment, not tax. Use this when the dividend is
    recorded already net of tax (e.g. Romanian dividends at TradeVille).
- **W-8BEN** is filed per broker. An account's `w_8ben_activated_at` (the
  first form) and `w_8ben_renewed_at` (the forms signed after it) apply to
  its own dividends; accounts without a first form of their own use the
  top-level dates. A W-8BEN stays in effect until 31 December of the third
  year after the year it was signed (one signed in 2026 lasts until
  31 Dec 2029), taking the date entered as the signing date. A dividend
  counts as post-treaty when its company is in the USA (by `country`, ISIN
  or symbol, whatever the payment currency) and it was paid while a form was
  in effect. Between a form's expiry and the next renewal, US dividends are
  pre-treaty again. The Taxes and Dividends pages show when each form runs
  out and any such gap; on the Manage page, add renewals to the account.
- `country` (optional) is the country of the issuer, used to group dividends
  for tax. Without it the app guesses from `isin`, the symbol suffix
  (`.RO`, `.PA`, `.DE`, `.AS`) or the currency. The suffix is where the
  share trades, not where the company is based (e.g. an Irish ETF traded as
  `XAIX.DE`), so set it explicitly when they differ.
- **Bonus shares** (free shares, e.g. from a capital increase through
  reserves) are a `Buy` with `"price": 0`. They join the position at no
  cost, lowering its average cost. The Manage page offers them as the
  "Bonus shares" type.
- **Subscription rights** from a rights issue are their own symbol: record
  receiving them as bonus shares and selling them as a `Sell`, so the
  proceeds count as a gain on securities rather than a dividend (e.g.
  `ETL.PA-DPS` for Eutelsat's 2025 rights).

The file is validated when it loads. If something is wrong, the app shows
every problem with its location (for example
`accounts[1].transactions[7].price: expected a number`) instead of loading.

## Live data

- **Prices** come from Yahoo Finance's chart API. Browsers can't call it
  directly (CORS), so the app calls `/api/yahoo/...` and the Vite server
  forwards it. **That proxy only exists in `npm run dev` and `npm run preview`**:
  a static deployment of `dist/` has no live prices.
- When a holding has no live price, it is valued at its average cost and the
  page says so ("No live price for …"), since its gain would otherwise show
  as 0% with no explanation. Price lookups are cached for 5 minutes and shared
  between pages.
- When Yahoo has no price history for a symbol (e.g. a delisted or acquired
  stock), the holding's chart shows your own trade prices instead, with a
  note saying so.
- **Exchange rates** come from exchangerate-api.com. If that fails, built-in
  rates from mid-2024 are used and the header shows
  "FX: built-in fallback rates".

## Taxes: assumptions and yearly upkeep

The tax pages are estimates to help prepare the Romanian _declarația unică_.
They are not tax advice; check the figures before filing.

Rules the app uses:

- **CASS** (health contribution) on investment income from year N is based on
  the minimum gross wage in force on **1 January of year N**. Raises during the
  year (such as 1 July 2026) don't change that year's brackets.
- **Tax rates** (dividends, interest, and the rates brokers withhold on gains)
  come from `TAX_YEARS` in `src/data/taxYears.ts`. A year that isn't in the
  table uses the latest configured year's rates.
- **Exchange rates:** amounts in other currencies are converted at the BNR
  yearly average for the income year (`src/data/bnrRates.ts`). Without one,
  today's live rate is used.
- Whenever a figure rests on a fallback (rates not configured, or the BNR
  average missing or covering only part of the year), the section shows an
  "Estimate" notice.
- **Foreign dividends and interest:** the Romanian tax is the year's rate on
  the gross amount, minus a credit for tax already withheld abroad. The
  credit is worked out **per country per year** and never exceeds the
  Romanian tax on that country's income: over-withholding on one payment
  offsets another from the same country, but not another country's, and never
  gives a refund. Romanian dividends are already taxed at source and need no
  declaration.
- **Romanian-source interest** is credited **per payment**: each payer's
  withholding is final for its own payment, so a bank that withheld too much
  on one payment doesn't cover tax another payer didn't withhold. Interest
  with nothing withheld (e.g. a deposit where the bank didn't withhold) shows
  the full rate as due, to declare and pay yourself.
- **Interest** tax is waived when it would be 0.5 or less per payment.
- **Gains on sells** use the average purchase cost per account and symbol,
  as Romanian brokers do (holdings show the same average cost). The Sell P&L
  table compares the tax each sell had withheld with the rate expected for
  its holding period (`gainsAtSource` in `TAX_YEARS`) and highlights sells
  that differ by more than half a percentage point. Differences can be
  genuine: brokers compute the gain in RON at each trade's exchange rate, so
  for foreign-currency stocks the RON gain differs from the gain in the
  stock's currency.

### Open accounting questions

These rules are the app's best reading of the tax code, not confirmed advice.
Check each one against the ANAF guide for the _declarația unică_ or with an
accountant before relying on the figures for a declaration:

1. **Foreign tax credit, per country per year.** The app credits tax withheld
   abroad against the Romanian tax on each country's total income for the
   year, capped at that Romanian tax (Romanian-source interest is credited
   per payment instead). Confirm that the credit is applied per country and
   per year, rather than per payment, and what proof of the foreign tax is
   required.
2. **Interest tax rate for 2026.** `TAX_YEARS` uses 10%. That is inferred from
   a Romanian bank still withholding 10% on interest during 2026, not taken
   from the law. Confirm the rate (and whether it changed along with the
   dividend rate, which rose to 16% in 2026).
3. **Rates on gains withheld by Romanian brokers.** The 2025 (1% / 3%) and
   2026 (3% / 6%) rates for shares held over / under one year match what the
   brokers withheld, but were not checked against the law. They only drive
   the Sell P&L "Expected Tax" check.
4. **BNR yearly averages for 2025.** `OFFICIAL_YEARLY_AVERAGES` in
   `src/data/bnrRates.ts` holds hand-entered figures that differ from the
   average of BNR's daily 2025 rates:

   | Currency | Entered | Average of daily rates |
   | -------- | ------- | ---------------------- |
   | USD      | 4.4705  | 4.4645                 |
   | EUR      | 5.0415  | 5.0431                 |
   | DKK      | 0.6755  | 0.6757                 |

   Compare both with BNR's published 2025 annual average and keep the
   official figure. The 2024 figures match to within 0.02%.

5. **CASS income base.** CASS income adds dividends and interest net of
   withheld tax, plus profitable sells net of tax, and ignores losing sells.
   Confirm whether the base should be gross or net, and whether losses on
   sells should reduce gains.

### Each new tax year

1. Add any minimum-wage change to `ROMANIAN_MINIMUM_WAGE_HISTORY` in
   `src/data/taxCalculator.ts`, with its start date and the government
   decision (HG) that set it.
2. Add the year to `TAX_YEARS` in `src/data/taxYears.ts`: dividend rate,
   interest rate, and the rates withheld on gains held under / over one year.
3. After the year ends, run `npm run update-bnr-rates <year>` to store its
   final BNR averages in `src/data/bnrYearlyAverages.json`. Running it during
   the year stores a year-to-date average, which the app flags as an estimate.
4. Compare with BNR's published annual average. If it differs, enter the
   published figure in `OFFICIAL_YEARLY_AVERAGES` (`src/data/bnrRates.ts`);
   it takes precedence.
5. Run `npm test`.

## Privacy

`npm run build` puts your `data/portfolio.json` into `dist/` (it's what the
app displays). Don't publish that build. `npm run build:demo` builds with only
the test portfolio and is safe to share.

## Project layout

```
src/
  api/          Yahoo prices (with a shared cache), exchange rates, portfolio file API client
  components/   Layout, charts, holdings tables, shared UI (SortableTh, notices)
  context/      PortfolioProvider and the usePortfolio hook
  data/         Loading, validating and editing the portfolio, cost basis, holdings, taxes
  hooks/        useTableSort, useCurrentPrices
  pages/        One file per page; Taxes, Performance and Manage split into sections
  test/         Test setup, fixtures, sample portfolio, fetch mock
vite/           Dev-server plugin that reads and saves data/portfolio.json
data/           portfolio_test.json (committed), your portfolio.json and backups/ (ignored)
scripts/        Maintenance scripts (populate-countries, update-bnr-rates)
```
