import {
  CURRENCY_SYMBOLS,
  REBALANCE_MODES,
  type CurrencySymbol,
  type PortfolioData,
  type RebalanceMode,
  type TransactionType,
} from "../types";
import { parseDate } from "../utils/dates";
import { PLAN_LIMITS } from "./investmentPlan";

const CURRENCIES: readonly CurrencySymbol[] = CURRENCY_SYMBOLS;
const TRANSACTION_TYPES: readonly TransactionType[] = [
  "Buy",
  "Sell",
  "Dividend",
  "Interest",
];
const MAX_REPORTED_ERRORS = 20;
const DIVIDEND_FEE_MEANINGS: readonly string[] = ["tax", "commission"];

export class PortfolioValidationError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    const shown = problems.slice(0, MAX_REPORTED_ERRORS);
    const more =
      problems.length > shown.length
        ? `\n…and ${problems.length - shown.length} more`
        : "";
    super(`Invalid portfolio file:\n${shown.join("\n")}${more}`);
    this.name = "PortfolioValidationError";
    this.problems = problems;
  }
}

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** DD-MM-YYYY that is also a real calendar date (rejects 31-02-2024). */
function isValidDate(v: unknown): boolean {
  if (typeof v !== "string") return false;
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(v);
  if (!m) return false;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(year, month - 1, day);
  return (
    d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day
  );
}

/**
 * Checks that parsed JSON matches PortfolioData, collecting every problem with
 * its path (e.g. "accounts[1].transactions[7].price: expected a number").
 * Returns a converted copy (see normalizePortfolio), or throws
 * PortfolioValidationError.
 */
export function validatePortfolio(data: unknown): PortfolioData {
  const problems: string[] = [];
  const fail = (path: string, msg: string) => problems.push(`${path}: ${msg}`);

  const str = (o: Json, key: string, path: string, optional = false) => {
    const v = o[key];
    if (v === undefined && optional) return;
    if (typeof v !== "string") fail(`${path}.${key}`, "expected a string");
  };
  const num = (o: Json, key: string, path: string) => {
    const v = o[key];
    if (typeof v !== "number" || !Number.isFinite(v)) {
      fail(`${path}.${key}`, "expected a number");
    }
  };
  const date = (o: Json, key: string, path: string, optional = false) => {
    const v = o[key];
    if (v === undefined && optional) return;
    if (!isValidDate(v)) fail(`${path}.${key}`, "expected a date as DD-MM-YYYY");
  };
  /** Optional W-8BEN renewals: a list of dates after the first form. */
  const renewals = (o: Json, path: string) => {
    const v = o.w_8ben_renewed_at;
    if (v === undefined) return;
    const key = `${path}.w_8ben_renewed_at`;
    if (!Array.isArray(v)) return fail(key, "expected a list of dates");
    if (!isValidDate(o.w_8ben_activated_at)) {
      return fail(key, "renewals need w_8ben_activated_at (the first form)");
    }
    const first = parseDate(o.w_8ben_activated_at as string);
    v.forEach((d: unknown, i) => {
      if (!isValidDate(d)) {
        fail(`${key}[${i}]`, "expected a date as DD-MM-YYYY");
      } else if (parseDate(d as string) <= first) {
        fail(`${key}[${i}]`, "expected a date after w_8ben_activated_at");
      }
    });
  };
  const currency = (o: Json, key: string, path: string) => {
    if (!CURRENCIES.includes(o[key] as CurrencySymbol)) {
      fail(`${path}.${key}`, `expected one of ${CURRENCIES.join(", ")}`);
    }
  };

  if (!isObject(data)) {
    throw new PortfolioValidationError(["(root): expected an object"]);
  }

  date(data, "updated_at", "(root)");
  date(data, "w_8ben_activated_at", "(root)", true);
  renewals(data, "(root)");

  const targets = data.target_asset_class_distribution;
  if (!isObject(targets)) {
    fail("target_asset_class_distribution", "expected an object");
  } else {
    for (const [k, v] of Object.entries(targets)) {
      if (typeof v !== "number" || !Number.isFinite(v)) {
        fail(`target_asset_class_distribution.${k}`, "expected a number");
      } else if (v < 0) {
        fail(`target_asset_class_distribution.${k}`, "expected a number ≥ 0");
      }
    }
  }

  const plan = data.investment_plan;
  if (plan !== undefined) {
    if (!isObject(plan)) {
      fail("investment_plan", "expected an object");
    } else {
      const inRange = (key: string, max = Infinity) => {
        const v = plan[key];
        if (v === undefined) return;
        if (typeof v !== "number" || !Number.isFinite(v)) {
          fail(`investment_plan.${key}`, "expected a number");
        } else if (v < 0 || v > max) {
          fail(
            `investment_plan.${key}`,
            max === Infinity
              ? "expected a number ≥ 0"
              : `expected a number from 0 to ${max}`
          );
        }
      };
      inRange("monthly_contribution");
      for (const [key, max] of Object.entries(PLAN_LIMITS)) inRange(key, max);
      if (plan.contribution_currency !== undefined) {
        currency(plan, "contribution_currency", "investment_plan");
      }
      if (
        plan.default_mode !== undefined &&
        !REBALANCE_MODES.includes(plan.default_mode as RebalanceMode)
      ) {
        fail(
          "investment_plan.default_mode",
          `expected one of ${REBALANCE_MODES.join(", ")}`
        );
      }
    }
  }

  if (!Array.isArray(data.accounts)) {
    fail("accounts", "expected an array");
  } else {
    data.accounts.forEach((acct: unknown, ai) => {
      const ap = `accounts[${ai}]`;
      if (!isObject(acct)) return fail(ap, "expected an object");
      str(acct, "account_name", ap);
      num(acct, "cash", ap);
      currency(acct, "currency", ap);
      date(acct, "w_8ben_activated_at", ap, true);
      renewals(acct, ap);
      if (
        acct.dividend_fee !== undefined &&
        !DIVIDEND_FEE_MEANINGS.includes(acct.dividend_fee as string)
      ) {
        fail(
          `${ap}.dividend_fee`,
          `expected one of ${DIVIDEND_FEE_MEANINGS.join(", ")}`
        );
      }
      if (!Array.isArray(acct.transactions)) {
        return fail(`${ap}.transactions`, "expected an array");
      }
      acct.transactions.forEach((tx: unknown, ti) => {
        const tp = `${ap}.transactions[${ti}]`;
        if (!isObject(tx)) return fail(tp, "expected an object");
        date(tx, "date", tp);
        currency(tx, "currency", tp);
        num(tx, "fee", tp);
        str(tx, "note", tp);
        str(tx, "country", tp, true);
        if (!TRANSACTION_TYPES.includes(tx.type as TransactionType)) {
          return fail(
            `${tp}.type`,
            `expected one of ${TRANSACTION_TYPES.join(", ")}`
          );
        }
        if (tx.type === "Interest") {
          num(tx, "amount", tp);
        } else {
          str(tx, "symbol", tp);
          str(tx, "name", tp);
          num(tx, "shares", tp);
          num(tx, "price", tp);
          str(tx, "isin", tp, true);
          if (tx.type === "Buy") {
            for (const key of ["sector", "industry"]) {
              const v = tx[key];
              if (typeof v !== "string" || v.trim() === "") {
                fail(
                  `${tp}.${key}`,
                  "expected a non-empty string (run npm run populate-industries)"
                );
              }
            }
          }
        }
      });
    });
  }

  if (!Array.isArray(data.watchlist)) {
    fail("watchlist", "expected an array");
  } else {
    data.watchlist.forEach((item: unknown, wi) => {
      const wp = `watchlist[${wi}]`;
      if (!isObject(item)) return fail(wp, "expected an object");
      str(item, "symbol", wp);
      currency(item, "currency", wp);
      str(item, "note", wp);
    });
  }

  if (problems.length > 0) throw new PortfolioValidationError(problems);
  return normalizePortfolio(data);
}

/**
 * Maps the file's single `fee` field to the named field for each type:
 * Buy -> commission, Sell/Dividend/Interest -> taxWithheld; for dividends
 * in accounts with dividend_fee "commission", -> commission. Returns a copy;
 * the input is assumed valid.
 */
function normalizePortfolio(data: Json): PortfolioData {
  const accounts = (data.accounts as Json[]).map((acct) => ({
    ...acct,
    transactions: (acct.transactions as Json[]).map((tx) => {
      const { fee, ...rest } = tx;
      if (tx.type === "Buy") return { ...rest, commission: fee };
      if (tx.type === "Dividend") {
        return acct.dividend_fee === "commission"
          ? { ...rest, commission: fee, taxWithheld: 0 }
          : { ...rest, commission: 0, taxWithheld: fee };
      }
      return { ...rest, taxWithheld: fee };
    }),
  }));
  return { ...data, accounts } as unknown as PortfolioData;
}
