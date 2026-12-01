import {
  useId,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { CURRENCY_SYMBOLS } from "../../types";
import { currencyLabel } from "../../utils/currency";
import type { RawPortfolio, RawTransaction } from "../../data/rawPortfolio";
import {
  feeLabel,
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
  const account = raw.accounts.find((a) => a.account_name === values.account);
  const security = isSecurityType(values.type);
  const bonus = values.type === "Bonus";

  /** Applies a change and refreshes the suggested note. */
  const update = (
    change: (v: TransactionFormValues) => TransactionFormValues
  ) => setValues((v) => withNote(change(v), noteTouched));

  const set = <K extends keyof TransactionFormValues>(
    key: K,
    value: TransactionFormValues[K]
  ) => update((v) => ({ ...v, [key]: value }));

  const onNote = (note: string) => {
    // Clearing the note hands it back to the suggestions.
    setNoteTouched(note !== "");
    setValues((v) => ({ ...v, note }));
  };

  // Picking a known symbol fills in its details. A detail follows the symbol
  // while it is empty or still what the previous symbol filled in; one the
  // user typed is kept.
  const onSymbol = (symbol: string) => {
    update((v) => {
      const prev = directory.get(v.symbol.trim().toUpperCase());
      const next = directory.get(symbol.trim().toUpperCase());
      const follow = (current: string, was?: string, now?: string) =>
        current === "" || current === (was ?? "") ? (now ?? "") : current;
      return {
        ...v,
        symbol,
        name: follow(v.name, prev?.name, next?.name),
        country: follow(v.country, prev?.country, next?.country),
        isin: follow(v.isin, prev?.isin, next?.isin),
        ...(next && { currency: next.currency }),
      };
    });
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
            onChange={(e) => set("type", e.target.value as FormType)}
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
              update((v) => ({
                ...v,
                account: e.target.value,
                currency: next?.currency ?? v.currency,
              }));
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
