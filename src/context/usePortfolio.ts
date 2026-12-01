import { createContext, useContext } from "react";
import type {
  Account,
  PortfolioData,
  CurrencySymbol,
  ExchangeRates,
  Holding,
  RatesStatus,
} from "../types";
import type { RawPortfolio } from "../data/rawPortfolio";

// Kept apart from PortfolioContext.tsx so that file exports only a component,
// which React Fast Refresh needs to hot-reload it without a full page reload.

export interface PortfolioState {
  portfolio: PortfolioData;
  selectedAccount: string | undefined;
  setSelectedAccount: (name: string | undefined) => void;
  /** The selected account, or all accounts when none is selected. */
  filteredAccounts: Account[];
  displayCurrency: CurrencySymbol;
  setDisplayCurrency: (c: CurrencySymbol) => void;
  rates: ExchangeRates;
  ratesStatus: RatesStatus;
  currentHoldings: Holding[];
  formerHoldings: Holding[];
  allCurrencies: CurrencySymbol[];
  /** Present only when edits can be saved (dev/preview server running). */
  editing: PortfolioEditing | null;
}

export interface PortfolioEditing {
  /** The portfolio file as on disk. */
  raw: RawPortfolio;
  /** Name of the file being edited, e.g. "portfolio.json". */
  file: string;
  /**
   * Applies an edit to the file and saves it. Rejects (saving nothing) with
   * PortfolioEditError, PortfolioValidationError or PortfolioSaveError.
   */
  update: (edit: (raw: RawPortfolio) => RawPortfolio) => Promise<void>;
}

export const PortfolioContext = createContext<PortfolioState | null>(null);

export function usePortfolio(): PortfolioState {
  const ctx = useContext(PortfolioContext);
  if (!ctx)
    throw new Error("usePortfolio must be used within PortfolioProvider");
  return ctx;
}
