import { useMemo } from "react";
import { useTableSort } from "../hooks/useTableSort";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from "recharts";
import { usePortfolio } from "../context/usePortfolio";
import StatsCard from "../components/common/StatsCard";
import AccountSelect from "../components/common/AccountSelect";
import CurrencySelect from "../components/common/CurrencySelect";
import { formatCurrency, convertCurrency } from "../utils/currency";
import { parseDate, formatDateStr } from "../utils/dates";
import { dividendNet, type DividendTransaction } from "../types";
import SortableTh from "../components/common/SortableTh";
import W8benValidityNote from "../components/common/W8benValidityNote";
import { tooltipStyle } from "../components/charts/chartStyles";
import {
  W8BEN_PRE_TREATY_RATE,
  W8BEN_POST_TREATY_RATE,
  describeW8benDates,
  getCountryFromSymbol,
  hasW8ben,
  w8benAllExpired,
  isPostTreaty,
  w8benPeriodsFor,
  type W8benPeriod,
} from "../data/taxCalculator";

interface DividendBySymbol {
  symbol: string;
  name: string;
  grossAmount: number;
  fees: number;
  netAmount: number;
  count: number;
  lastPayment: string;
  yieldOnCost: number | null;
}

interface MonthlyDividend {
  month: string;
  amount: number;
}

interface YearlyDividend {
  year: string;
  gross: number;
  net: number;
  yoyGrowth: number | null;
}

export default function DividendsPage() {
  const {
    portfolio,
    filteredAccounts,
    currentHoldings,
    displayCurrency,
    rates,
  } = usePortfolio();

  const anyW8ben = hasW8ben(portfolio);

  const dividendTxs = useMemo(() => {
    const txs: (DividendTransaction & {
      account: string;
      w8benPeriods: W8benPeriod[];
    })[] = [];
    for (const acct of filteredAccounts) {
      const w8benPeriods = w8benPeriodsFor(acct, portfolio);
      for (const tx of acct.transactions) {
        if (tx.type === "Dividend") {
          txs.push({ ...tx, account: acct.account_name, w8benPeriods });
        }
      }
    }
    return txs;
  }, [filteredAccounts, portfolio]);

  const totalGross = useMemo(
    () =>
      dividendTxs.reduce(
        (s, t) =>
          s +
          convertCurrency(
            t.shares * t.price,
            t.currency,
            displayCurrency,
            rates
          ),
        0
      ),
    [dividendTxs, displayCurrency, rates]
  );

  const totalFees = useMemo(
    () =>
      dividendTxs.reduce(
        (s, t) =>
          s +
          convertCurrency(t.taxWithheld, t.currency, displayCurrency, rates),
        0
      ),
    [dividendTxs, displayCurrency, rates]
  );

  // Broker charges on dividend payments (accounts with dividend_fee "commission").
  const totalCommission = useMemo(
    () =>
      dividendTxs.reduce(
        (s, t) =>
          s + convertCurrency(t.commission, t.currency, displayCurrency, rates),
        0
      ),
    [dividendTxs, displayCurrency, rates]
  );

  const totalNet = totalGross - totalFees - totalCommission;
  const effectiveTaxRate = totalGross > 0 ? totalFees / totalGross : 0;

  const totalInvested = useMemo(() => {
    let total = 0;
    for (const h of currentHoldings) {
      total += convertCurrency(
        h.totalInvested,
        h.currency,
        displayCurrency,
        rates
      );
    }
    return total;
  }, [currentHoldings, displayCurrency, rates]);

  const portfolioDividendYield =
    totalInvested > 0 ? (totalNet / totalInvested) * 100 : 0;

  const treatyStats = useMemo(() => {
    if (!anyW8ben) return null;

    let preTreatyGross = 0;
    let preTreatyFee = 0;
    let postTreatyGross = 0;
    let postTreatyFee = 0;
    let postTreatyCount = 0;

    for (const tx of dividendTxs) {
      const country = getCountryFromSymbol(
        tx.symbol,
        tx.currency,
        tx.isin,
        tx.country
      );
      if (country !== "USA") continue;
      const gross = convertCurrency(
        tx.shares * tx.price,
        tx.currency,
        displayCurrency,
        rates
      );
      const fee = convertCurrency(
        tx.taxWithheld,
        tx.currency,
        displayCurrency,
        rates
      );
      if (isPostTreaty(tx, tx.w8benPeriods)) {
        postTreatyGross += gross;
        postTreatyFee += fee;
        postTreatyCount += 1;
      } else {
        preTreatyGross += gross;
        preTreatyFee += fee;
      }
    }

    const hypotheticalTax = postTreatyGross * W8BEN_PRE_TREATY_RATE;
    const actualTax = postTreatyGross * W8BEN_POST_TREATY_RATE;
    const taxSaved = hypotheticalTax - actualTax;

    return {
      preTreatyGross,
      preTreatyFee,
      preTreatyEffectiveRate:
        preTreatyGross > 0 ? preTreatyFee / preTreatyGross : null,
      postTreatyGross,
      postTreatyFee,
      postTreatyEffectiveRate:
        postTreatyGross > 0 ? postTreatyFee / postTreatyGross : null,
      postTreatyCount,
      taxSaved,
    };
  }, [anyW8ben, dividendTxs, displayCurrency, rates]);

  const investedBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of currentHoldings) {
      const inv = convertCurrency(
        h.totalInvested,
        h.currency,
        displayCurrency,
        rates
      );
      map.set(h.symbol, (map.get(h.symbol) ?? 0) + inv);
    }
    return map;
  }, [currentHoldings, displayCurrency, rates]);

  const bySymbol = useMemo<DividendBySymbol[]>(() => {
    const map = new Map<string, DividendBySymbol>();
    for (const tx of dividendTxs) {
      const existing = map.get(tx.symbol);
      const gross = convertCurrency(
        tx.shares * tx.price,
        tx.currency,
        displayCurrency,
        rates
      );
      const fee = convertCurrency(
        tx.taxWithheld,
        tx.currency,
        displayCurrency,
        rates
      );
      const net = convertCurrency(
        dividendNet(tx),
        tx.currency,
        displayCurrency,
        rates
      );
      if (existing) {
        existing.grossAmount += gross;
        existing.fees += fee;
        existing.netAmount += net;
        existing.count += 1;
        if (parseDate(tx.date) > parseDate(existing.lastPayment)) {
          existing.lastPayment = tx.date;
        }
      } else {
        map.set(tx.symbol, {
          symbol: tx.symbol,
          name: tx.name,
          grossAmount: gross,
          fees: fee,
          netAmount: net,
          count: 1,
          lastPayment: tx.date,
          yieldOnCost: null,
        });
      }
    }
    for (const [symbol, data] of map) {
      const invested = investedBySymbol.get(symbol);
      if (invested && invested > 0) {
        data.yieldOnCost = (data.netAmount / invested) * 100;
      }
    }
    return Array.from(map.values()).sort((a, b) => b.netAmount - a.netAmount);
  }, [dividendTxs, displayCurrency, rates, investedBySymbol]);

  type DivHoldingSortKey =
    "symbol" | "net" | "tax" | "yieldOnCost" | "payments" | "lastPayment";
  const divHoldingComparators = useMemo(
    () => ({
      symbol: (a: DividendBySymbol, b: DividendBySymbol) =>
        a.symbol.localeCompare(b.symbol),
      net: (a: DividendBySymbol, b: DividendBySymbol) =>
        a.netAmount - b.netAmount,
      tax: (a: DividendBySymbol, b: DividendBySymbol) => a.fees - b.fees,
      yieldOnCost: (a: DividendBySymbol, b: DividendBySymbol) =>
        (a.yieldOnCost ?? 0) - (b.yieldOnCost ?? 0),
      payments: (a: DividendBySymbol, b: DividendBySymbol) => a.count - b.count,
      lastPayment: (a: DividendBySymbol, b: DividendBySymbol) =>
        parseDate(a.lastPayment).getTime() - parseDate(b.lastPayment).getTime(),
    }),
    []
  );
  const divHoldingSort = useTableSort(
    bySymbol,
    divHoldingComparators as Record<
      DivHoldingSortKey,
      (a: DividendBySymbol, b: DividendBySymbol) => number
    >,
    "net" as DivHoldingSortKey
  );

  const monthly = useMemo<MonthlyDividend[]>(() => {
    const map = new Map<string, number>();
    for (const tx of dividendTxs) {
      const date = parseDate(tx.date);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const net = convertCurrency(
        dividendNet(tx),
        tx.currency,
        displayCurrency,
        rates
      );
      map.set(key, (map.get(key) ?? 0) + net);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, amount]) => ({ month, amount: +amount.toFixed(2) }));
  }, [dividendTxs, displayCurrency, rates]);

  const yearly = useMemo<YearlyDividend[]>(() => {
    const map = new Map<number, { gross: number; net: number }>();
    for (const tx of dividendTxs) {
      const year = parseDate(tx.date).getFullYear();
      const entry = map.get(year) ?? { gross: 0, net: 0 };
      entry.gross += convertCurrency(
        tx.shares * tx.price,
        tx.currency,
        displayCurrency,
        rates
      );
      entry.net += convertCurrency(
        dividendNet(tx),
        tx.currency,
        displayCurrency,
        rates
      );
      map.set(year, entry);
    }
    const sorted = Array.from(map.entries()).sort(([a], [b]) => a - b);
    return sorted.map(([year, d], i) => {
      const prevNet = i > 0 ? sorted[i - 1]![1].net : null;
      const yoyGrowth =
        prevNet && prevNet > 0 ? ((d.net - prevNet) / prevNet) * 100 : null;
      return {
        year: String(year),
        gross: +d.gross.toFixed(2),
        net: +d.net.toFixed(2),
        yoyGrowth,
      };
    });
  }, [dividendTxs, displayCurrency, rates]);

  const projectedAnnual = useMemo(() => {
    if (dividendTxs.length === 0) return 0;
    const dates = dividendTxs.map((t) => parseDate(t.date).getTime());
    const earliest = Math.min(...dates);
    const latest = Math.max(...dates);
    const spanYears = (latest - earliest) / (365.25 * 24 * 60 * 60 * 1000);
    if (spanYears < 0.1) return totalNet * 4;
    return totalNet / spanYears;
  }, [dividendTxs, totalNet]);

  const recentPayments = useMemo(() => {
    return [...dividendTxs]
      .sort((a, b) => parseDate(b.date).getTime() - parseDate(a.date).getTime())
      .slice(0, 15);
  }, [dividendTxs]);

  const fmtPct = (rate: number) => `${(rate * 100).toFixed(1)}%`;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">Dividends</h1>
        <div className="flex items-center gap-3">
          <AccountSelect />
          <CurrencySelect />
        </div>
      </div>

      {/* W-8BEN Status Banner */}
      {anyW8ben && (
        <div className="mb-6 bg-blue-500/10 border border-blue-500/30 rounded-xl p-4 flex items-start gap-3">
          <div className="mt-0.5 text-blue-400 text-lg leading-none">
            &#9873;
          </div>
          <div>
            <div className="text-sm font-semibold text-blue-300 mb-0.5">
              W-8BEN Treaty {w8benAllExpired(portfolio) ? "Expired" : "Active"}
            </div>
            <div className="text-xs text-blue-400/80">
              Activated{" "}
              <span className="font-medium text-blue-300">
                {describeW8benDates(portfolio)}
              </span>
              . US dividend withholding reduced from{" "}
              <span className="font-medium text-blue-300">
                {fmtPct(W8BEN_PRE_TREATY_RATE)}
              </span>{" "}
              to{" "}
              <span className="font-medium text-blue-300">
                {fmtPct(W8BEN_POST_TREATY_RATE)}
              </span>{" "}
              for US dividends paid while a form is in effect.
            </div>
            <W8benValidityNote
              portfolio={portfolio}
              className="text-xs text-blue-400/80 mt-1"
              emphasisClassName="text-blue-300"
            />
          </div>
        </div>
      )}

      {/* Overall Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-8">
        <StatsCard
          label="Gross Dividends"
          value={formatCurrency(totalGross, displayCurrency)}
        />
        <StatsCard
          label="Withholding Tax"
          value={formatCurrency(totalFees, displayCurrency)}
        />
        <StatsCard
          label="Net Dividends"
          value={formatCurrency(totalNet, displayCurrency)}
          trend="up"
        />
        <StatsCard
          label="Projected Annual"
          value={formatCurrency(projectedAnnual, displayCurrency)}
        />
        <StatsCard
          label="Effective Tax Rate"
          value={fmtPct(effectiveTaxRate)}
        />
        <StatsCard
          label="Yield on Cost"
          value={`${portfolioDividendYield.toFixed(2)}%`}
          subValue="total divs / invested"
        />
      </div>

      {/* W-8BEN Treaty Breakdown */}
      {treatyStats && (
        <div className="mb-8">
          <h2 className="text-sm font-medium text-muted mb-3 uppercase tracking-wide">
            W-8BEN Treaty Impact (USD Dividends)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-card rounded-xl p-4 border border-white/5">
              <div className="text-xs text-muted uppercase tracking-wide mb-3">
                Pre-Treaty (30% rate)
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted">Gross</span>
                  <span className="text-white">
                    {formatCurrency(
                      treatyStats.preTreatyGross,
                      displayCurrency
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Withheld</span>
                  <span className="text-loss">
                    {formatCurrency(treatyStats.preTreatyFee, displayCurrency)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-white/10 pt-2 mt-2">
                  <span className="text-muted">Net</span>
                  <span className="text-gain font-medium">
                    {formatCurrency(
                      treatyStats.preTreatyGross - treatyStats.preTreatyFee,
                      displayCurrency
                    )}
                  </span>
                </div>
                {treatyStats.preTreatyEffectiveRate !== null && (
                  <div className="flex justify-between">
                    <span className="text-muted">Effective rate</span>
                    <span className="text-amber-400 font-medium">
                      {fmtPct(treatyStats.preTreatyEffectiveRate)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-card rounded-xl p-4 border border-blue-500/20">
              <div className="text-xs text-blue-400 uppercase tracking-wide mb-3">
                Post-Treaty (10% rate) &middot; {treatyStats.postTreatyCount}{" "}
                payments
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted">Gross</span>
                  <span className="text-white">
                    {formatCurrency(
                      treatyStats.postTreatyGross,
                      displayCurrency
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Withheld</span>
                  <span className="text-loss">
                    {formatCurrency(treatyStats.postTreatyFee, displayCurrency)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-white/10 pt-2 mt-2">
                  <span className="text-muted">Net</span>
                  <span className="text-gain font-medium">
                    {formatCurrency(
                      treatyStats.postTreatyGross - treatyStats.postTreatyFee,
                      displayCurrency
                    )}
                  </span>
                </div>
                {treatyStats.postTreatyEffectiveRate !== null && (
                  <div className="flex justify-between">
                    <span className="text-muted">Effective rate</span>
                    <span className="text-blue-400 font-medium">
                      {fmtPct(treatyStats.postTreatyEffectiveRate)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-card rounded-xl p-4 border border-green-500/20">
              <div className="text-xs text-green-400 uppercase tracking-wide mb-3">
                W-8BEN Savings
              </div>
              <div className="space-y-2 text-sm">
                <div className="text-muted text-xs mb-1">
                  Tax saved vs. 30% withholding on post-treaty dividends
                </div>
                <div className="text-3xl font-bold text-gain mt-2">
                  {formatCurrency(treatyStats.taxSaved, displayCurrency)}
                </div>
                {treatyStats.postTreatyGross > 0 && (
                  <div className="text-xs text-muted mt-1">
                    {fmtPct(W8BEN_PRE_TREATY_RATE)} &rarr;{" "}
                    {fmtPct(W8BEN_POST_TREATY_RATE)} on{" "}
                    {formatCurrency(
                      treatyStats.postTreatyGross,
                      displayCurrency
                    )}{" "}
                    gross
                  </div>
                )}
                {treatyStats.postTreatyCount === 0 && (
                  <div className="text-xs text-muted mt-1">
                    No post-treaty USD dividends received yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        {/* Yearly Growth */}
        <div className="bg-card rounded-xl p-5 border border-white/5">
          <h2 className="text-sm font-medium text-muted mb-4 uppercase tracking-wide">
            Yearly Dividend Income
          </h2>
          {yearly.length > 0 ? (
            <div>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={yearly}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(255,255,255,0.05)"
                  />
                  <XAxis
                    dataKey="year"
                    tick={{ fill: "#9ca3af", fontSize: 11 }}
                    stroke="rgba(255,255,255,0.1)"
                  />
                  <YAxis
                    tick={{ fill: "#9ca3af", fontSize: 11 }}
                    stroke="rgba(255,255,255,0.1)"
                  />
                  <Tooltip {...tooltipStyle} />
                  <Legend wrapperStyle={{ color: "#9ca3af", fontSize: 12 }} />
                  <Bar
                    dataKey="gross"
                    name="Gross"
                    fill="#60a5fa"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="net"
                    name="Net"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
              {yearly.length > 1 && (
                <div className="flex items-center gap-4 mt-3 pt-3 border-t border-white/5 flex-wrap">
                  {yearly.map((y) =>
                    y.yoyGrowth !== null ? (
                      <div key={y.year} className="text-xs">
                        <span className="text-muted">{y.year}:</span>{" "}
                        <span
                          className={`font-medium ${
                            y.yoyGrowth >= 0 ? "text-gain" : "text-loss"
                          }`}
                        >
                          {y.yoyGrowth >= 0 ? "+" : ""}
                          {y.yoyGrowth.toFixed(1)}% YoY
                        </span>
                      </div>
                    ) : null
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="text-muted text-sm text-center py-10">
              No dividend data yet
            </div>
          )}
        </div>

        {/* Monthly Timeline */}
        <div className="bg-card rounded-xl p-5 border border-white/5">
          <h2 className="text-sm font-medium text-muted mb-4 uppercase tracking-wide">
            Monthly Dividend Income
          </h2>
          {monthly.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={monthly}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(255,255,255,0.05)"
                />
                <XAxis
                  dataKey="month"
                  tick={{ fill: "#9ca3af", fontSize: 11 }}
                  stroke="rgba(255,255,255,0.1)"
                />
                <YAxis
                  tick={{ fill: "#9ca3af", fontSize: 11 }}
                  stroke="rgba(255,255,255,0.1)"
                />
                <Tooltip {...tooltipStyle} />
                <Bar
                  dataKey="amount"
                  name="Net Income"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="text-muted text-sm text-center py-10">
              No dividend data yet
            </div>
          )}
        </div>
      </div>

      {/* By Symbol Chart */}
      <div className="bg-card rounded-xl p-5 border border-white/5 mb-8">
        <h2 className="text-sm font-medium text-muted mb-4 uppercase tracking-wide">
          Dividends by Symbol
        </h2>
        {bySymbol.length > 0 ? (
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={bySymbol} layout="vertical">
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgba(255,255,255,0.05)"
              />
              <XAxis
                type="number"
                tick={{ fill: "#9ca3af", fontSize: 11 }}
                stroke="rgba(255,255,255,0.1)"
              />
              <YAxis
                dataKey="symbol"
                type="category"
                tick={{ fill: "#9ca3af", fontSize: 11 }}
                stroke="rgba(255,255,255,0.1)"
                width={70}
              />
              <Tooltip {...tooltipStyle} />
              <Legend wrapperStyle={{ color: "#9ca3af", fontSize: 12 }} />
              <Bar
                dataKey="grossAmount"
                name="Gross"
                fill="#60a5fa"
                radius={[0, 4, 4, 0]}
              />
              <Bar
                dataKey="netAmount"
                name="Net"
                fill="#10b981"
                radius={[0, 4, 4, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="text-muted text-sm text-center py-10">
            No dividend data yet
          </div>
        )}
      </div>

      {/* Holdings & Recent Payments Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        {/* Dividend Table */}
        <div className="lg:col-span-2 bg-card rounded-xl border border-white/5 overflow-auto">
          <div className="p-4 border-b border-white/5">
            <h2 className="text-sm font-medium text-muted uppercase tracking-wide">
              Dividend Income by Holding
            </h2>
          </div>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-white/10">
                <SortableTh
                  sort={divHoldingSort}
                  sortKey="symbol"
                  className="py-2 px-3 text-xs text-muted uppercase tracking-wide"
                >
                  Symbol
                </SortableTh>
                <th className="py-2 px-3 text-xs text-muted uppercase tracking-wide">
                  Name
                </th>
                <SortableTh
                  sort={divHoldingSort}
                  sortKey="net"
                  className="py-2 px-3 text-xs text-muted uppercase tracking-wide text-right"
                >
                  Net
                </SortableTh>
                <SortableTh
                  sort={divHoldingSort}
                  sortKey="tax"
                  className="py-2 px-3 text-xs text-muted uppercase tracking-wide text-right"
                >
                  Tax
                </SortableTh>
                <th className="py-2 px-3 text-xs text-muted uppercase tracking-wide text-right">
                  Eff. Rate
                </th>
                <SortableTh
                  sort={divHoldingSort}
                  sortKey="yieldOnCost"
                  className="py-2 px-3 text-xs text-muted uppercase tracking-wide text-right"
                >
                  Yield on Cost
                </SortableTh>
                <SortableTh
                  sort={divHoldingSort}
                  sortKey="payments"
                  className="py-2 px-3 text-xs text-muted uppercase tracking-wide text-right"
                >
                  Payments
                </SortableTh>
                <SortableTh
                  sort={divHoldingSort}
                  sortKey="lastPayment"
                  className="py-2 px-3 text-xs text-muted uppercase tracking-wide text-right"
                >
                  Last Payment
                </SortableTh>
              </tr>
            </thead>
            <tbody>
              {divHoldingSort.sorted.map((d) => {
                const effectiveRate =
                  d.grossAmount > 0 ? d.fees / d.grossAmount : 0;
                return (
                  <tr
                    key={d.symbol}
                    className="border-b border-white/5 hover:bg-white/5"
                  >
                    <td className="py-2.5 px-3 text-sm font-medium text-white">
                      {d.symbol}
                    </td>
                    <td className="py-2.5 px-3 text-sm text-muted truncate max-w-[120px]">
                      {d.name}
                    </td>
                    <td className="py-2.5 px-3 text-sm text-right text-gain">
                      {formatCurrency(d.netAmount, displayCurrency)}
                    </td>
                    <td className="py-2.5 px-3 text-sm text-right text-muted">
                      {formatCurrency(d.fees, displayCurrency)}
                    </td>
                    <td className="py-2.5 px-3 text-sm text-right text-muted">
                      {d.grossAmount > 0 ? fmtPct(effectiveRate) : "\u2014"}
                    </td>
                    <td className="py-2.5 px-3 text-sm text-right">
                      {d.yieldOnCost !== null ? (
                        <span className="text-blue-400 font-medium">
                          {d.yieldOnCost.toFixed(2)}%
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-sm text-right text-muted">
                      {d.count}
                    </td>
                    <td className="py-2.5 px-3 text-sm text-right text-muted whitespace-nowrap">
                      {formatDateStr(d.lastPayment)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {bySymbol.length === 0 && (
            <div className="text-center text-muted py-8 text-sm">
              No dividends received yet
            </div>
          )}
        </div>

        {/* Recent Payments */}
        <div className="bg-card rounded-xl border border-white/5">
          <div className="p-4 border-b border-white/5">
            <h2 className="text-sm font-medium text-muted uppercase tracking-wide">
              Recent Payments
            </h2>
          </div>
          <div className="p-4 space-y-3">
            {recentPayments.length > 0 ? (
              recentPayments.map((tx, i) => {
                const net = convertCurrency(
                  dividendNet(tx),
                  tx.currency,
                  displayCurrency,
                  rates
                );
                return (
                  <div
                    key={`${tx.date}-${tx.symbol}-${i}`}
                    className="flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white truncate">
                          {tx.symbol}
                        </div>
                        <div className="text-xs text-muted">
                          {formatDateStr(tx.date)}
                        </div>
                      </div>
                    </div>
                    <div className="text-sm text-gain font-medium shrink-0 ml-3">
                      {formatCurrency(net, displayCurrency)}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="text-center text-muted py-8 text-sm">
                No payments yet
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
