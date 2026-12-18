import {
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { CURRENCY_SYMBOLS } from "../../types";
import { currencyLabel } from "../../utils/currency";
import type { RawPortfolio, RawTransaction } from "../../data/rawPortfolio";
import { defaultClassification } from "../../data/industry";
import { lookupClassification } from "../../api/marketData";
import {
  classificationOptions,
  feeLabel,
  interestCountry,
  isBuyType,
  isSecurityType,
  noteOptions,
  rawFromForm,
  suggestNote,
  symbolDirectory,
  type FormErrors,
  type FormRef,
  type FormType,
  type TransactionFormValues,
} from "./formModel";

const TYPES: Array<[FormType, string]> = [
  ["Buy", "Buy"],
  ["Bonus", "Bonus shares"],
  ["Sell", "Sell"],
  ["Dividend", "Dividend"],
  ["Interest", "Interest"],
];

const inputClass =
  "w-full bg-surface border border-white/10 text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 aria-[invalid=true]:border-red-500/60";

interface TransactionFormProps {
  raw: RawPortfolio;
  initial: TransactionFormValues;
  /** The transaction being edited, so unknown keys are kept. */
  existing?: RawTransaction;
  /** Its position, so it doesn't count toward the holding it changes. */
  editingRef?: FormRef;
  title: string;
  submitLabel: string;
  busy: boolean;
  /** Resolves to true when saved; the form then closes. */
  onSubmit: (account: string, tx: RawTransaction) => Promise<boolean>;
  onCancel: () => void;
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs text-muted mb-1">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p className="text-xs text-muted mt-1" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="text-xs text-red-400 mt-1" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Add/edit form for one transaction of any type. */
export default function TransactionForm({
  raw,
  initial,
  existing,
  editingRef,
  title,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: TransactionFormProps) {
  // The note follows the other fields (see suggestNote) until the user types
  // in it; an existing transaction's non-empty note counts as typed.
  const [noteTouched, setNoteTouched] = useState(() => !!existing?.note);
  const withNote = (v: TransactionFormValues, touched: boolean) =>
    touched ? v : { ...v, note: suggestNote(raw, v, editingRef) };
  const [values, setValues] = useState(() =>
    withNote(initial, !!existing?.note)
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const uid = useId();
  const id = (field: string) => `${uid}-${field}`;

  const directory = useMemo(() => symbolDirectory(raw), [raw]);
  const notes = useMemo(
    () => noteOptions(raw, values.type),
    [raw, values.type]
  );
  const classes = useMemo(() => classificationOptions(raw), [raw]);
  const industryOptions =
    classes.industries.get(values.sector.trim()) ??
    [...new Set([...classes.industries.values()].flat())].sort((a, b) =>
      a.localeCompare(b)
    );
  const [lookup, setLookup] = useState<"idle" | "busy" | "notFound">("idle");
  const lookupRequest = useRef(0);
  const account = raw.accounts.find((a) => a.account_name === values.account);
  const security = isSecurityType(values.type);
  const bonus = values.type === "Bonus";
  const buy = isBuyType(values.type);

  /** Applies a change and refreshes the suggested note. */
  const update = (
    change: (v: TransactionFormValues) => TransactionFormValues
  ) => setValues((v) => withNote(change(v), noteTouched));

  const set = <K extends keyof TransactionFormValues>(
    key: K,
    value: TransactionFormValues[K]
  ) => update((v) => ({ ...v, [key]: value }));

  // Defaults that depend on the type and account: a dividend is entered as
  // 1 share at the total amount (the file's convention), and interest takes
  // the country of the account's latest interest payment. Like the symbol's
  // details, a default follows while the field is empty or still holds the
  // previous default; a value the user typed is kept.
  const defaultShares = (v: TransactionFormValues) =>
    v.type === "Dividend" ? "1" : "";
  const defaultCountry = (v: TransactionFormValues) =>
    v.type === "Interest" ? interestCountry(raw, v.account, editingRef) : "";
  const follow = (current: string, was?: string, now?: string) =>
    current === "" || current === (was ?? "") ? (now ?? "") : current;
  const withDefaults = (
    prev: TransactionFormValues,
    next: TransactionFormValues
  ): TransactionFormValues => ({
    ...next,
    shares: follow(next.shares, defaultShares(prev), defaultShares(next)),
    country: follow(next.country, defaultCountry(prev), defaultCountry(next)),
  });

  const onNote = (note: string) => {
    // Clearing the note hands it back to the suggestions.
    setNoteTouched(note !== "");
    setValues((v) => ({ ...v, note }));
  };

  // Picking a known symbol fills in its details. A detail follows the symbol
  // while it is empty or still what the previous symbol filled in; one the
  // user typed is kept. Sector and industry come from the symbol's buys in
  // the file, or the fixed labels for crypto and ETFs; "Look up" asks Yahoo
  // for the rest.
  const onSymbol = (symbol: string) => {
    lookupRequest.current++;
    setLookup("idle");
    update((v) => {
      const prevSymbol = v.symbol.trim().toUpperCase();
      const nextSymbol = symbol.trim().toUpperCase();
      const prev = directory.get(prevSymbol);
      const next = directory.get(nextSymbol);
      // An unknown symbol hands the currency back to the account, unless the
      // user changed it; otherwise typing "VWCE" past a known "V" would keep
      // V's currency.
      const accountCurrency = raw.accounts.find(
        (a) => a.account_name === v.account
      )?.currency;
      const currency = next
        ? next.currency
        : prev && v.currency === prev.currency
          ? (accountCurrency ?? v.currency)
          : v.currency;
      const name = follow(v.name, prev?.name, next?.name);
      const prevClass =
        prev?.sector !== undefined
          ? prev
          : defaultClassification(prevSymbol, v.name);
      const nextClass =
        next?.sector !== undefined
          ? next
          : defaultClassification(nextSymbol, name);
      return {
        ...v,
        symbol,
        name,
        country: follow(v.country, prev?.country, next?.country),
        isin: follow(v.isin, prev?.isin, next?.isin),
        sector: follow(v.sector, prevClass?.sector, nextClass?.sector),
        industry: follow(v.industry, prevClass?.industry, nextClass?.industry),
        currency,
      };
    });
  };

  /** Fills sector and industry (and an empty name) from Yahoo. */
  const onLookup = async () => {
    const symbol = values.symbol.trim().toUpperCase();
    if (!symbol) return;
    const request = ++lookupRequest.current;
    setLookup("busy");
    const found = await lookupClassification(symbol);
    // Ignore the answer if the symbol changed meanwhile.
    if (request !== lookupRequest.current) return;
    setLookup(found ? "idle" : "notFound");
    if (!found) return;
    setValues((v) => ({
      ...v,
      sector: found.sector,
      industry: found.industry,
      name: v.name.trim() ? v.name : (found.name ?? v.name),
    }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { tx, errors: found } = rawFromForm(values, existing);
    setErrors(found);
    if (!tx) return;
    await onSubmit(values.account, tx);
  };

  const describedBy = (field: keyof TransactionFormValues) =>
    errors[field] ? `${id(field)}-error` : undefined;
  const invalid = (field: keyof TransactionFormValues) =>
    errors[field] ? true : undefined;

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={title}
      className="bg-card rounded-xl border border-blue-500/30 p-5 mb-6"
    >
      <h3 className="text-sm font-semibold text-white mb-4">{title}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Field id={id("type")} label="Type">
          <select
            id={id("type")}
            value={values.type}
            onChange={(e) => {
              const type = e.target.value as FormType;
              // Turning into a buy: take the symbol's known classification.
              update((v) => {
                if (!isBuyType(type) || v.sector || v.industry) {
                  return withDefaults(v, { ...v, type });
                }
                const sym = v.symbol.trim().toUpperCase();
                const known = directory.get(sym);
                const c =
                  known?.sector !== undefined
                    ? known
                    : defaultClassification(sym, v.name);
                return withDefaults(v, {
                  ...v,
                  type,
                  sector: c?.sector ?? "",
                  industry: c?.industry ?? "",
                });
              });
            }}
            className={inputClass}
          >
            {TYPES.map(([t, label]) => (
              <option key={t} value={t}>
                {label}
              </option>
            ))}
          </select>
          {bonus && (
            <p className="text-xs text-muted mt-1">
              Free shares (e.g. from a capital increase): added at zero cost,
              lowering the average cost.
            </p>
          )}
        </Field>
        <Field id={id("account")} label="Account" error={errors.account}>
          <select
            id={id("account")}
            value={values.account}
            onChange={(e) => {
              const next = raw.accounts.find(
                (a) => a.account_name === e.target.value
              );
              update((v) =>
                withDefaults(v, {
                  ...v,
                  account: e.target.value,
                  currency: next?.currency ?? v.currency,
                })
              );
            }}
            aria-invalid={invalid("account")}
            aria-describedby={describedBy("account")}
            className={inputClass}
          >
            <option value="">Choose…</option>
            {raw.accounts.map((a) => (
              <option key={a.account_name} value={a.account_name}>
                {a.account_name} ({a.currency})
              </option>
            ))}
          </select>
        </Field>
        <Field id={id("date")} label="Date" error={errors.date}>
          <input
            id={id("date")}
            type="date"
            value={values.date}
            onChange={(e) => set("date", e.target.value)}
            aria-invalid={invalid("date")}
            aria-describedby={describedBy("date")}
            className={inputClass}
          />
        </Field>
        <Field id={id("currency")} label="Currency">
          <select
            id={id("currency")}
            value={values.currency}
            onChange={(e) =>
              set(
                "currency",
                e.target.value as TransactionFormValues["currency"]
              )
            }
            className={inputClass}
          >
            {CURRENCY_SYMBOLS.map((c) => (
              <option key={c} value={c}>
                {c} ({currencyLabel(c)})
              </option>
            ))}
          </select>
        </Field>

        {security ? (
          <>
            <Field id={id("symbol")} label="Symbol" error={errors.symbol}>
              <input
                id={id("symbol")}
                list={id("symbols")}
                value={values.symbol}
                onChange={(e) => onSymbol(e.target.value)}
                aria-invalid={invalid("symbol")}
                aria-describedby={describedBy("symbol")}
                className={inputClass}
                autoComplete="off"
              />
              <datalist id={id("symbols")}>
                {[...directory.keys()].sort().map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
            <Field id={id("name")} label="Name" hint="Defaults to the symbol">
              <input
                id={id("name")}
                value={values.name}
                onChange={(e) => set("name", e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field
              id={id("shares")}
              label={values.type === "Dividend" ? "Shares held" : "Shares"}
              error={errors.shares}
              hint={
                values.type === "Dividend"
                  ? "Keep 1 to enter the total dividend below"
                  : undefined
              }
            >
              <input
                id={id("shares")}
                inputMode="decimal"
                value={values.shares}
                onChange={(e) => set("shares", e.target.value)}
                aria-invalid={invalid("shares")}
                aria-describedby={describedBy("shares")}
                className={inputClass}
              />
            </Field>
            {!bonus && (
              <Field
                id={id("price")}
                label={
                  values.type === "Dividend" ? "Dividend per share" : "Price"
                }
                error={errors.price}
              >
                <input
                  id={id("price")}
                  inputMode="decimal"
                  value={values.price}
                  onChange={(e) => set("price", e.target.value)}
                  aria-invalid={invalid("price")}
                  aria-describedby={describedBy("price")}
                  className={inputClass}
                />
              </Field>
            )}
          </>
        ) : (
          <Field id={id("amount")} label="Amount" error={errors.amount}>
            <input
              id={id("amount")}
              inputMode="decimal"
              value={values.amount}
              onChange={(e) => set("amount", e.target.value)}
              aria-invalid={invalid("amount")}
              aria-describedby={describedBy("amount")}
              className={inputClass}
            />
          </Field>
        )}

        {!bonus && (
          <Field
            id={id("fee")}
            label={feeLabel(values.type, account?.dividend_fee)}
            error={errors.fee}
          >
            <input
              id={id("fee")}
              inputMode="decimal"
              value={values.fee}
              onChange={(e) => set("fee", e.target.value)}
              aria-invalid={invalid("fee")}
              aria-describedby={describedBy("fee")}
              className={inputClass}
            />
          </Field>
        )}
        <Field
          id={id("country")}
          label="Country"
          hint={security ? "Issuer's country (optional)" : "Optional"}
        >
          <input
            id={id("country")}
            value={values.country}
            onChange={(e) => set("country", e.target.value)}
            className={inputClass}
          />
        </Field>
        {security && (
          <Field id={id("isin")} label="ISIN" hint="Optional">
            <input
              id={id("isin")}
              value={values.isin}
              onChange={(e) => set("isin", e.target.value)}
              className={inputClass}
            />
          </Field>
        )}
        {buy && (
          <>
            <Field
              id={id("sector")}
              label="Sector"
              error={errors.sector}
              hint={
                values.symbol.trim()
                  ? `Applies to every buy of ${values.symbol.trim().toUpperCase()}`
                  : undefined
              }
            >
              <div className="flex gap-2">
                <input
                  id={id("sector")}
                  list={id("sectors")}
                  value={values.sector}
                  onChange={(e) => set("sector", e.target.value)}
                  aria-invalid={invalid("sector")}
                  aria-describedby={describedBy("sector")}
                  className={inputClass}
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={onLookup}
                  disabled={!values.symbol.trim() || lookup === "busy"}
                  title="Fill in the sector and industry from Yahoo Finance"
                  className="shrink-0 px-3 text-xs rounded-lg bg-white/5 text-muted hover:text-white disabled:opacity-50"
                >
                  {lookup === "busy" ? "Looking up…" : "Look up"}
                </button>
              </div>
              <datalist id={id("sectors")}>
                {classes.sectors.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              {lookup === "notFound" && (
                <p role="status" className="text-xs text-amber-400 mt-1">
                  Not found, enter it manually.
                </p>
              )}
            </Field>
            <Field id={id("industry")} label="Industry" error={errors.industry}>
              <input
                id={id("industry")}
                list={id("industries")}
                value={values.industry}
                onChange={(e) => set("industry", e.target.value)}
                aria-invalid={invalid("industry")}
                aria-describedby={describedBy("industry")}
                className={inputClass}
                autoComplete="off"
              />
              <datalist id={id("industries")}>
                {industryOptions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
          </>
        )}
        <div className="sm:col-span-2">
          <Field
            id={id("note")}
            label="Note"
            hint={
              noteTouched
                ? undefined
                : "Filled in from the other fields until you type here"
            }
          >
            <input
              id={id("note")}
              list={id("notes")}
              value={values.note}
              onChange={(e) => onNote(e.target.value)}
              className={inputClass}
              autoComplete="off"
            />
            <datalist id={id("notes")}>
              {notes.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </Field>
        </div>
      </div>
      <div className="flex gap-3 mt-5">
        <button
          type="submit"
          disabled={busy}
          className="px-4 py-2 text-sm rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-500 disabled:opacity-50"
        >
          {busy ? "Saving…" : submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 text-sm rounded-lg bg-white/5 text-muted hover:text-white"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
