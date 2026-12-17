import type { RawAccount, RawPortfolio, RawTransaction } from "./rawPortfolio";
import type { InvestmentPlan, PortfolioData } from "../types";
import { parseDate } from "../utils/dates";
import { validatePortfolio } from "./validatePortfolio";
import { targetsAddUp, targetsSum } from "./investmentPlan";

/**
 * Edits on the raw portfolio file. Each function returns a new portfolio and
 * leaves its input untouched. A transaction is identified by its account and
 * its position in that account's list, which is the order of the file.
 */

export interface TransactionRef {
  account: string;
  index: number;
}

export class PortfolioEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PortfolioEditError";
  }
}

function findAccount(p: RawPortfolio, name: string): number {
  const i = p.accounts.findIndex((a) => a.account_name === name);
  if (i < 0) throw new PortfolioEditError(`No account named "${name}".`);
  return i;
}

function withAccount(
  p: RawPortfolio,
  index: number,
  account: RawAccount
): RawPortfolio {
  const accounts = [...p.accounts];
  accounts[index] = account;
  return { ...p, accounts };
}

/**
 * Inserts a transaction keeping the list in date order: after every
 * transaction on or before its date, so same-day entries keep their order.
 */
function insertByDate(
  list: readonly RawTransaction[],
  tx: RawTransaction
): RawTransaction[] {
  const t = parseDate(tx.date).getTime();
  let at = list.length;
  while (at > 0 && parseDate(list[at - 1]!.date).getTime() > t) at--;
  return [...list.slice(0, at), tx, ...list.slice(at)];
}

/**
 * Sector and industry belong to the company, not the trade: a Buy's
 * classification is copied to every other Buy of its symbol, in every
 * account, so a reclassification is a single edit.
 */
function syncClassification(p: RawPortfolio, tx: RawTransaction): RawPortfolio {
  const { symbol, sector, industry } = tx;
  if (tx.type !== "Buy" || !symbol || !sector || !industry) return p;
  let changed = false;
  const accounts = p.accounts.map((a) => {
    let touched = false;
    const transactions = a.transactions.map((t) => {
      if (
        t.type !== "Buy" ||
        t.symbol !== symbol ||
        (t.sector === sector && t.industry === industry)
      ) {
        return t;
      }
      touched = true;
      return { ...t, sector, industry };
    });
    if (!touched) return a;
    changed = true;
    return { ...a, transactions };
  });
  return changed ? { ...p, accounts } : p;
}

export function addTransaction(
  p: RawPortfolio,
  accountName: string,
  tx: RawTransaction
): RawPortfolio {
  const i = findAccount(p, accountName);
  const account = p.accounts[i]!;
  return syncClassification(
    withAccount(p, i, {
      ...account,
      transactions: insertByDate(account.transactions, tx),
    }),
    tx
  );
}

export function deleteTransaction(
  p: RawPortfolio,
  ref: TransactionRef
): RawPortfolio {
  const i = findAccount(p, ref.account);
  const account = p.accounts[i]!;
  if (!account.transactions[ref.index]) {
    throw new PortfolioEditError(
      `No transaction #${ref.index + 1} in "${ref.account}".`
    );
  }
  return withAccount(p, i, {
    ...account,
    transactions: account.transactions.filter((_, j) => j !== ref.index),
  });
}

/**
 * Replaces a transaction, possibly moving it to another account. It is
 * re-inserted by date, so changing the date moves it within the list.
 */
export function updateTransaction(
  p: RawPortfolio,
  ref: TransactionRef,
  toAccount: string,
  tx: RawTransaction
): RawPortfolio {
  findAccount(p, toAccount); // fail before removing anything
  return addTransaction(deleteTransaction(p, ref), toAccount, tx);
}

export interface AccountSettings {
  account_name: string;
  cash: number;
  currency: RawAccount["currency"];
  /** DD-MM-YYYY, or undefined to use the portfolio-wide date. */
  w_8ben_activated_at?: string;
  /** DD-MM-YYYY dates of later forms; empty or undefined for none. */
  w_8ben_renewed_at?: string[];
  /** "tax" is the default and is not written to the file. */
  dividend_fee?: "tax" | "commission";
}

/** Copies settings onto an account, dropping optional keys left empty. */
function applySettings(account: RawAccount, s: AccountSettings): RawAccount {
  const next: RawAccount = {
    ...account,
    account_name: s.account_name,
    cash: s.cash,
    currency: s.currency,
  };
  if (s.w_8ben_activated_at) next.w_8ben_activated_at = s.w_8ben_activated_at;
  else delete next.w_8ben_activated_at;
  if (s.w_8ben_activated_at && s.w_8ben_renewed_at?.length) {
    next.w_8ben_renewed_at = s.w_8ben_renewed_at;
  } else delete next.w_8ben_renewed_at;
  if (s.dividend_fee === "commission") next.dividend_fee = "commission";
  else delete next.dividend_fee;
  return next;
}

function assertNameFree(p: RawPortfolio, name: string, except?: number) {
  if (!name.trim()) throw new PortfolioEditError("Account name is required.");
  const clash = p.accounts.findIndex(
    (a, i) => i !== except && a.account_name === name
  );
  if (clash >= 0) {
    throw new PortfolioEditError(`An account named "${name}" already exists.`);
  }
}

export function addAccount(p: RawPortfolio, s: AccountSettings): RawPortfolio {
  assertNameFree(p, s.account_name);
  // Key order as in the file: name, cash, currency, settings, transactions.
  const account = applySettings(
    {
      account_name: s.account_name,
      cash: s.cash,
      currency: s.currency,
      transactions: [],
    },
    s
  );
  const { transactions, ...head } = account;
  return { ...p, accounts: [...p.accounts, { ...head, transactions }] };
}

/** Updates an account's settings; renaming keeps its transactions. */
export function updateAccount(
  p: RawPortfolio,
  name: string,
  s: AccountSettings
): RawPortfolio {
  const i = findAccount(p, name);
  assertNameFree(p, s.account_name, i);
  const { transactions, ...head } = applySettings(p.accounts[i]!, s);
  return withAccount(p, i, { ...head, transactions });
}

/** Removes an account, but only if it has no transactions. */
export function deleteAccount(p: RawPortfolio, name: string): RawPortfolio {
  const i = findAccount(p, name);
  if (p.accounts[i]!.transactions.length > 0) {
    throw new PortfolioEditError(
      `"${name}" still has transactions; delete or move them first.`
    );
  }
  return { ...p, accounts: p.accounts.filter((_, j) => j !== i) };
}

/**
 * Sets a top-level key, keeping the file's key order: replaced in place if
 * present, otherwise inserted right after `after` (or at the end).
 */
function withTopLevelKey(
  p: RawPortfolio,
  key: string,
  value: unknown,
  after: string
): RawPortfolio {
  if (key in p) return { ...p, [key]: value };
  const entries: [string, unknown][] = [];
  let inserted = false;
  for (const [k, v] of Object.entries(p)) {
    entries.push([k, v]);
    if (k === after) {
      entries.push([key, value]);
      inserted = true;
    }
  }
  if (!inserted) entries.push([key, value]);
  return Object.fromEntries(entries) as RawPortfolio;
}

/** Saves the investment plan settings; fields left undefined are dropped. */
export function setInvestmentPlan(
  p: RawPortfolio,
  plan: InvestmentPlan
): RawPortfolio {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(plan)) {
    if (v === undefined) continue;
    if (typeof v === "number" && (!Number.isFinite(v) || v < 0)) {
      throw new PortfolioEditError(
        `${k.replace(/_/g, " ")} must be a number of 0 or more.`
      );
    }
    clean[k] = v;
  }
  return withTopLevelKey(
    p,
    "investment_plan",
    clean,
    "target_asset_class_distribution"
  );
}

/** Replaces the target allocation, which must add up to 100%. */
export function setTargetDistribution(
  p: RawPortfolio,
  targets: Record<string, number>
): RawPortfolio {
  const entries = Object.entries(targets);
  if (entries.length === 0) {
    throw new PortfolioEditError("Set a target for at least one class.");
  }
  for (const [name, v] of entries) {
    if (!name.trim()) throw new PortfolioEditError("Class names are required.");
    if (!Number.isFinite(v) || v < 0 || v > 100) {
      throw new PortfolioEditError(
        `The target for ${name} must be between 0 and 100.`
      );
    }
  }
  if (!targetsAddUp(targets)) {
    const sum = Math.round(targetsSum(targets) * 100) / 100;
    throw new PortfolioEditError(`Targets must add up to 100% (now ${sum}%).`);
  }
  return withTopLevelKey(
    p,
    "target_asset_class_distribution",
    { ...targets },
    "w_8ben_renewed_at"
  );
}

/**
 * Applies an edit, stamps `updated_at` with today's date and validates the
 * result. Throws PortfolioEditError or PortfolioValidationError (nothing is
 * saved in that case).
 */
export function applyEdit(
  raw: RawPortfolio,
  edit: (p: RawPortfolio) => RawPortfolio,
  now = new Date()
): { raw: RawPortfolio; portfolio: PortfolioData } {
  const next = { ...edit(raw), updated_at: todayDdMmYyyy(now) };
  return { raw: next, portfolio: validatePortfolio(next) };
}

/** Today as DD-MM-YYYY (the file's date format). */
export function todayDdMmYyyy(now = new Date()): string {
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${now.getFullYear()}`;
}
