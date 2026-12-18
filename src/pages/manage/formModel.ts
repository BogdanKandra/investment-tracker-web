import type { CurrencySymbol, TransactionType } from "../../types";
import type {
  RawAccount,
  RawPortfolio,
  RawTransaction,
} from "../../data/rawPortfolio";

/**
 * Transaction types offered by the form. "Bonus" (free shares, e.g. from a
 * capital increase through reserves) is stored as a Buy at price 0: the
 * shares join the position without adding cost, so the average cost drops.
 */
export type FormType = TransactionType | "Bonus";

/** Free shares are stored as a Buy at price 0. */
export const isBonusShares = (tx: RawTransaction) =>
  tx.type === "Buy" && tx.price === 0;

/** Form state for one transaction; numbers are kept as typed. */
export interface TransactionFormValues {
  type: FormType;
  account: string;
  /** YYYY-MM-DD, as used by <input type="date">. */
  date: string;
  symbol: string;
  name: string;
  shares: string;
  price: string;
  amount: string;
  currency: CurrencySymbol;
  fee: string;
  note: string;
  country: string;
  isin: string;
  sector: string;
  industry: string;
}

export type FormErrors = Partial<Record<keyof TransactionFormValues, string>>;

const KNOWN_KEYS = new Set([
  "date",
  "type",
  "symbol",
  "name",
  "shares",
  "price",
  "amount",
  "currency",
  "fee",
  "note",
  "country",
  "isin",
  "sector",
  "industry",
]);

export const isSecurityType = (t: FormType) => t !== "Interest";

/** Types stored as a Buy, which carry the sector and industry. */
export const isBuyType = (t: FormType) => t === "Buy" || t === "Bonus";

/** DD-MM-YYYY (file) -> YYYY-MM-DD (date input). */
export function toInputDate(ddMmYyyy: string): string {
  const [d, m, y] = ddMmYyyy.split("-");
  return `${y}-${m}-${d}`;
}

/** YYYY-MM-DD (date input) -> DD-MM-YYYY (file). */
export function toFileDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}-${m}-${y}`;
}

/** What `fee` means for this type, in the user's words. */
export function feeLabel(
  type: FormType,
  dividendFee: RawAccount["dividend_fee"]
): string {
  if (type === "Buy" || type === "Bonus") return "Commission";
  if (type === "Dividend" && dividendFee === "commission") {
    return "Broker commission";
  }
  return "Tax withheld";
}

export function emptyForm(
  account: RawAccount | undefined,
  type: FormType = "Buy",
  today = new Date()
): TransactionFormValues {
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return {
    type,
    account: account?.account_name ?? "",
    date: iso,
    symbol: "",
    name: "",
    shares: "",
    price: "",
    amount: "",
    currency: account?.currency ?? "$",
    fee: "0",
    note: "",
    country: "",
    isin: "",
    sector: "",
    industry: "",
  };
}

export function formFromRaw(
  tx: RawTransaction,
  account: string
): TransactionFormValues {
  const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  return {
    type: isBonusShares(tx) ? "Bonus" : tx.type,
    account,
    date: toInputDate(tx.date),
    symbol: str(tx.symbol),
    name: str(tx.name),
    shares: str(tx.shares),
    price: str(tx.price),
    amount: str(tx.amount),
    currency: tx.currency,
    fee: str(tx.fee),
    note: str(tx.note),
    country: str(tx.country),
    isin: str(tx.isin),
    sector: str(tx.sector),
    industry: str(tx.industry),
  };
}

/** Parses a typed number, accepting a comma as decimal separator. */
function parseNumber(s: string): number | null {
  const t = s.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function isRealDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  return (
    dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d
  );
}

/**
 * Validates the form and builds the transaction as stored in the file, in
 * the file's key order. Extra keys of an existing transaction are kept.
 */
export function rawFromForm(
  f: TransactionFormValues,
  existing?: RawTransaction
): { tx: RawTransaction | null; errors: FormErrors } {
  const errors: FormErrors = {};
  if (!f.account) errors.account = "Choose an account.";
  if (!isRealDate(f.date)) errors.date = "Enter a valid date.";

  const bonus = f.type === "Bonus";
  // Free shares carry no cost and no fee.
  const fee = bonus ? 0 : (parseNumber(f.fee) ?? 0);
  if (!bonus && (fee < 0 || parseNumber(f.fee || "0") === null)) {
    errors.fee = "Must be zero or more.";
  }

  const positive = (key: "shares" | "price" | "amount", label: string) => {
    const n = parseNumber(f[key]);
    if (n === null || n <= 0) {
      errors[key] = `${label} must be a number above zero.`;
      return 0;
    }
    return n;
  };

  let core: Record<string, unknown>;
  if (isSecurityType(f.type)) {
    const symbol = f.symbol.trim().toUpperCase();
    if (!symbol) errors.symbol = "Symbol is required.";
    const shares = positive("shares", "Shares");
    const price = bonus
      ? 0
      : positive(
          "price",
          f.type === "Dividend" ? "Dividend per share" : "Price"
        );
    core = {
      date: toFileDate(f.date),
      type: bonus ? "Buy" : f.type,
      symbol,
      name: f.name.trim() || symbol,
      shares,
      price,
      currency: f.currency,
      fee,
      note: f.note.trim(),
    };
  } else {
    const amount = positive("amount", "Amount");
    core = {
      date: toFileDate(f.date),
      type: f.type,
      amount,
      currency: f.currency,
      fee,
      note: f.note.trim(),
    };
  }
  if (f.country.trim()) core.country = f.country.trim();
  if (isBuyType(f.type)) {
    const sector = f.sector.trim();
    const industry = f.industry.trim();
    if (!sector) errors.sector = "Sector is required.";
    if (!industry) errors.industry = "Industry is required.";
    core.sector = sector;
    core.industry = industry;
  }
  if (isSecurityType(f.type) && f.isin.trim()) {
    core.isin = f.isin.trim().toUpperCase();
  }

  // Keep keys this form doesn't know about (e.g. added by a script).
  const extra = Object.fromEntries(
    Object.entries(existing ?? {}).filter(([k]) => !KNOWN_KEYS.has(k))
  );

  if (Object.keys(errors).length > 0) return { tx: null, errors };
  return { tx: { ...core, ...extra } as RawTransaction, errors };
}

const EPSILON = 1e-9;

/** Where a transaction being edited sits, so it isn't counted twice. */
export interface FormRef {
  account: string;
  index: number;
}

/**
 * Shares of `symbol` held in an account from its transactions dated on or
 * before `date` (DD-MM-YYYY), leaving out the one being edited.
 */
function sharesHeld(
  p: RawPortfolio,
  account: string,
  symbol: string,
  date: string,
  exclude?: FormRef
): number {
  const acct = p.accounts.find((a) => a.account_name === account);
  if (!acct || !symbol) return 0;
  const [d, m, y] = date.split("-").map(Number);
  const limit = new Date(y!, m! - 1, d).getTime();
  let held = 0;
  acct.transactions.forEach((t, i) => {
    if (exclude && exclude.account === account && exclude.index === i) return;
    if (t.symbol !== symbol || (t.type !== "Buy" && t.type !== "Sell")) return;
    const [td, tm, ty] = t.date.split("-").map(Number);
    if (new Date(ty!, tm! - 1, td).getTime() > limit) return;
    held += t.type === "Buy" ? (t.shares ?? 0) : -(t.shares ?? 0);
  });
  return held;
}

/**
 * The note this kind of transaction usually gets:
 *  - Buy: "Accumulation" if the account already holds the symbol, else
 *    "Initiation";
 *  - Sell: "Total Sell" if it sells everything held, else "Partial Sell";
 *  - Bonus shares: "Bonus Shares";
 *  - Dividend: empty;
 *  - Interest: the note of the account's latest interest payment (e.g.
 *    "Savings Account Interest"), else "Free Funds Interest".
 */
export function suggestNote(
  p: RawPortfolio,
  f: TransactionFormValues,
  exclude?: FormRef
): string {
  const symbol = f.symbol.trim().toUpperCase();
  const date = isRealDate(f.date) ? toFileDate(f.date) : "31-12-9999";
  switch (f.type) {
    case "Buy":
      return sharesHeld(p, f.account, symbol, date, exclude) > EPSILON
        ? "Accumulation"
        : "Initiation";
    case "Sell": {
      const held = sharesHeld(p, f.account, symbol, date, exclude);
      const selling = parseNumber(f.shares);
      return selling !== null && held > EPSILON && held - selling <= EPSILON
        ? "Total Sell"
        : "Partial Sell";
    }
    case "Bonus":
      return "Bonus Shares";
    case "Dividend":
      return "";
    case "Interest": {
      const acct = p.accounts.find((a) => a.account_name === f.account);
      const notes = (acct?.transactions ?? [])
        .filter(
          (t, i) =>
            t.type === "Interest" &&
            t.note &&
            !(exclude?.account === f.account && exclude.index === i)
        )
        .map((t) => t.note);
      return notes[notes.length - 1] ?? "Free Funds Interest";
    }
  }
}

/**
 * Country of the account's latest interest payment that has one, to prefill
 * the next; empty if there is none. Leaves out the transaction being edited.
 */
export function interestCountry(
  p: RawPortfolio,
  account: string,
  exclude?: FormRef
): string {
  const acct = p.accounts.find((a) => a.account_name === account);
  const countries = (acct?.transactions ?? [])
    .filter(
      (t, i) =>
        t.type === "Interest" &&
        t.country &&
        !(exclude?.account === account && exclude.index === i)
    )
    .map((t) => t.country!);
  return countries[countries.length - 1] ?? "";
}

/** The form type a stored transaction belongs to. */
export const formTypeOf = (t: RawTransaction): FormType =>
  isBonusShares(t) ? "Bonus" : t.type;

/** Notes already used with this transaction type, most frequent first. */
export function noteOptions(p: RawPortfolio, type: FormType): string[] {
  const counts = new Map<string, number>();
  for (const a of p.accounts) {
    for (const t of a.transactions) {
      if (formTypeOf(t) === type && t.note) {
        counts.set(t.note, (counts.get(t.note) ?? 0) + 1);
      }
    }
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([note]) => note);
}

export interface SymbolInfo {
  name: string;
  currency: CurrencySymbol;
  country?: string;
  isin?: string;
  sector?: string;
  industry?: string;
}

/**
 * Latest known name/currency/country/ISIN per symbol, and the sector and
 * industry of its latest Buy (other types don't carry them), to prefill the
 * form.
 */
export function symbolDirectory(p: RawPortfolio): Map<string, SymbolInfo> {
  const map = new Map<string, SymbolInfo>();
  for (const a of p.accounts) {
    for (const t of a.transactions) {
      if (!t.symbol) continue;
      const prev = map.get(t.symbol);
      const sector = t.type === "Buy" && t.sector ? t.sector : prev?.sector;
      const industry =
        t.type === "Buy" && t.industry ? t.industry : prev?.industry;
      map.set(t.symbol, {
        name: t.name ?? t.symbol,
        currency: t.currency,
        ...(t.country !== undefined && { country: t.country }),
        ...(t.isin !== undefined && { isin: t.isin }),
        ...(sector !== undefined && { sector }),
        ...(industry !== undefined && { industry }),
      });
    }
  }
  return map;
}

/** Sectors used in the file, and the industries used with each, sorted. */
export function classificationOptions(p: RawPortfolio): {
  sectors: string[];
  industries: Map<string, string[]>;
} {
  const bySector = new Map<string, Set<string>>();
  for (const a of p.accounts) {
    for (const t of a.transactions) {
      if (t.type !== "Buy" || !t.sector) continue;
      const set = bySector.get(t.sector) ?? new Set<string>();
      if (t.industry) set.add(t.industry);
      bySector.set(t.sector, set);
    }
  }
  const sort = (xs: Iterable<string>) =>
    [...xs].sort((a, b) => a.localeCompare(b));
  return {
    sectors: sort(bySector.keys()),
    industries: new Map(
      [...bySector].map(([s, set]) => [s, sort(set)] as const)
    ),
  };
}
