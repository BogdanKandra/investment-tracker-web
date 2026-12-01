import {
  useCallback,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PortfolioContext, type PortfolioState } from "../context/usePortfolio";
import {
  getCurrentHoldings,
  getFormerHoldings,
} from "../data/holdingAggregator";
import { applyEdit } from "../data/portfolioEdits";
import type { RawPortfolio } from "../data/rawPortfolio";
import type {
  CurrencySymbol,
  ExchangeRates,
  PortfolioData,
  RatesStatus,
} from "../types";
import { makeRates, toRawPortfolio } from "./fixtures";
import { samplePortfolio } from "./samplePortfolio";

export interface RenderOptions {
  portfolio?: PortfolioData;
  rates?: ExchangeRates;
  ratesStatus?: RatesStatus;
  displayCurrency?: CurrencySymbol;
  selectedAccount?: string;
  route?: string;
  /** Allow edits (as when the dev server's API is available). */
  editable?: boolean;
  /**
   * Called with the file content an edit would save. Throw to simulate the
   * server refusing the save.
   */
  onSave?: (raw: RawPortfolio) => void | Promise<void>;
}

/**
 * Provides the same context PortfolioProvider does, but synchronously from a
 * given portfolio (no file loading or rate fetching). Account and currency
 * selection are real state, so selector interactions work; with `editable`,
 * edits go through the same applyEdit() as the app and are kept in memory.
 */
function TestPortfolioProvider({
  children,
  initialPortfolio,
  rates,
  ratesStatus,
  initialCurrency,
  initialAccount,
  editable,
  onSave,
}: {
  children: ReactNode;
  initialPortfolio: PortfolioData;
  rates: ExchangeRates;
  ratesStatus: RatesStatus;
  initialCurrency: CurrencySymbol;
  initialAccount: string | undefined;
  editable: boolean;
  onSave?: (raw: RawPortfolio) => void | Promise<void>;
}) {
  const [portfolio, setPortfolio] = useState(initialPortfolio);
  const [raw, setRaw] = useState(
    () => toRawPortfolio(initialPortfolio) as unknown as RawPortfolio
  );
  const [selectedAccount, setSelectedAccount] = useState(initialAccount);
  const [displayCurrency, setDisplayCurrency] = useState(initialCurrency);

  const update = useCallback(
    async (edit: (r: RawPortfolio) => RawPortfolio) => {
      const next = applyEdit(raw, edit);
      await onSave?.(next.raw);
      setRaw(next.raw);
      setPortfolio(next.portfolio);
    },
    [raw, onSave]
  );

  const value = useMemo<PortfolioState>(
    () => ({
      portfolio,
      selectedAccount,
      setSelectedAccount,
      filteredAccounts: selectedAccount
        ? portfolio.accounts.filter((a) => a.account_name === selectedAccount)
        : portfolio.accounts,
      displayCurrency,
      setDisplayCurrency,
      rates,
      ratesStatus,
      currentHoldings: getCurrentHoldings(portfolio.accounts, selectedAccount),
      formerHoldings: getFormerHoldings(portfolio.accounts, selectedAccount),
      allCurrencies: ["€", "$", "RON", "DKK"],
      editing: editable ? { raw, file: "portfolio.json", update } : null,
    }),
    [
      portfolio,
      selectedAccount,
      displayCurrency,
      rates,
      ratesStatus,
      editable,
      raw,
      update,
    ]
  );

  return (
    <PortfolioContext.Provider value={value}>
      {children}
    </PortfolioContext.Provider>
  );
}

/** Renders `ui` inside a router and a portfolio context (sample data by default). */
export function renderWithPortfolio(
  ui: ReactElement,
  {
    portfolio = samplePortfolio,
    rates = makeRates(),
    ratesStatus = { source: "live", asOf: "2026-11-24" },
    displayCurrency = "$",
    selectedAccount,
    route = "/",
    editable = false,
    onSave,
  }: RenderOptions = {}
) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <TestPortfolioProvider
        initialPortfolio={portfolio}
        rates={rates}
        ratesStatus={ratesStatus}
        initialCurrency={displayCurrency}
        initialAccount={selectedAccount}
        editable={editable}
        onSave={onSave}
      >
        {ui}
      </TestPortfolioProvider>
    </MemoryRouter>
  );
}
