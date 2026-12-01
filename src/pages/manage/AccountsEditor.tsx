import { useId, useState, type FormEvent } from "react";
import { CURRENCY_SYMBOLS, type CurrencySymbol } from "../../types";
import type { RawAccount } from "../../data/rawPortfolio";
import type { PortfolioEditing } from "../../context/usePortfolio";
import {
  addAccount,
  deleteAccount,
  updateAccount,
  type AccountSettings,
} from "../../data/portfolioEdits";
import { currencyLabel, formatCurrency } from "../../utils/currency";
import { formatDateStr } from "../../utils/dates";
import { toFileDate, toInputDate } from "./formModel";

const inputClass =
  "w-full bg-surface border border-white/10 text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500";

interface AccountFormValues {
  name: string;
  cash: string;
  currency: CurrencySymbol;
  w8ben: string; // YYYY-MM-DD or ""
  /** Later W-8BEN forms, YYYY-MM-DD ("" while being filled in). */
  renewals: string[];
  dividendFee: "tax" | "commission";
}

const fromAccount = (a: RawAccount): AccountFormValues => ({
  name: a.account_name,
  cash: String(a.cash),
  currency: a.currency,
  w8ben: a.w_8ben_activated_at ? toInputDate(a.w_8ben_activated_at) : "",
  renewals: (a.w_8ben_renewed_at ?? []).map(toInputDate),
  dividendFee: a.dividend_fee === "commission" ? "commission" : "tax",
});

const EMPTY: AccountFormValues = {
  name: "",
  cash: "0",
  currency: "$",
  w8ben: "",
  renewals: [],
  dividendFee: "tax",
};

/** Year of the latest W-8BEN form entered (first date or a renewal). */
function latestW8benYear(v: AccountFormValues): number {
  return Math.max(
    ...[v.w8ben, ...v.renewals]
      .filter(Boolean)
      .map((d) => Number(d.slice(0, 4)))
  );
}

/** Validates account form values; returns settings or an error message. */
function toSettings(
  v: AccountFormValues
): { settings: AccountSettings } | { error: string } {
  const cash = Number(v.cash.trim().replace(",", "."));
  if (v.cash.trim() === "" || !Number.isFinite(cash)) {
    return { error: "Cash must be a number." };
  }
  // YYYY-MM-DD strings compare in date order.
  const renewals = v.renewals.filter(Boolean).sort();
  if (renewals.length > 0 && !v.w8ben) {
    return { error: "Enter the first W-8BEN date before any renewal." };
  }
  if (renewals.some((r) => r <= v.w8ben)) {
    return {
      error: "Each W-8BEN renewal must be after the first W-8BEN date.",
    };
  }
  return {
    settings: {
      account_name: v.name.trim(),
      cash,
      currency: v.currency,
      ...(v.w8ben && { w_8ben_activated_at: toFileDate(v.w8ben) }),
      w_8ben_renewed_at: renewals.map(toFileDate),
      dividend_fee: v.dividendFee,
    },
  };
}

function AccountForm({
  initial,
  title,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: AccountFormValues;
  title: string;
  submitLabel: string;
  busy: boolean;
  onSubmit: (s: AccountSettings) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const uid = useId();
  const id = (f: string) => `${uid}-${f}`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = toSettings(v);
    if ("error" in r) return setError(r.error);
    setError(null);
    await onSubmit(r.settings);
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={title}
      className="bg-card rounded-xl border border-blue-500/30 p-5 mb-4"
    >
      <h3 className="text-sm font-semibold text-white mb-4">{title}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div>
          <label htmlFor={id("name")} className="block text-xs text-muted mb-1">
            Account name
          </label>
          <input
            id={id("name")}
            value={v.name}
            onChange={(e) => setV({ ...v, name: e.target.value })}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={id("cash")} className="block text-xs text-muted mb-1">
            Cash
          </label>
          <input
            id={id("cash")}
            inputMode="decimal"
            value={v.cash}
            onChange={(e) => setV({ ...v, cash: e.target.value })}
            className={inputClass}
          />
        </div>
        <div>
          <label
            htmlFor={id("currency")}
            className="block text-xs text-muted mb-1"
          >
            Currency
          </label>
          <select
            id={id("currency")}
            value={v.currency}
            onChange={(e) =>
              setV({ ...v, currency: e.target.value as CurrencySymbol })
            }
            className={inputClass}
          >
            {CURRENCY_SYMBOLS.map((c) => (
              <option key={c} value={c}>
                {c} ({currencyLabel(c)})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor={id("w8ben")}
            className="block text-xs text-muted mb-1"
          >
            W-8BEN date
          </label>
          <input
            id={id("w8ben")}
            type="date"
            value={v.w8ben}
            onChange={(e) => setV({ ...v, w8ben: e.target.value })}
            className={inputClass}
          />
          <p className="text-xs text-muted mt-1">
            {v.w8ben
              ? `In effect until 31 Dec ${latestW8benYear(v) + 3} (end of the third year after signing)`
              : "Empty: use the portfolio-wide date"}
          </p>
        </div>
        <div>
          <label htmlFor={id("fee")} className="block text-xs text-muted mb-1">
            Dividend fee means
          </label>
          <select
            id={id("fee")}
            value={v.dividendFee}
            onChange={(e) =>
              setV({
                ...v,
                dividendFee: e.target.value as "tax" | "commission",
              })
            }
            className={inputClass}
          >
            <option value="tax">Tax withheld</option>
            <option value="commission">Broker commission</option>
          </select>
        </div>
      </div>
      {(v.w8ben || v.renewals.length > 0) && (
        <fieldset className="mt-4">
          <legend className="text-xs text-muted mb-1">W-8BEN renewals</legend>
          {v.renewals.map((r, i) => (
            <div key={i} className="flex items-center gap-2 mb-2 max-w-xs">
              <input
                type="date"
                aria-label={`W-8BEN renewal ${i + 1}`}
                value={r}
                onChange={(e) =>
                  setV({
                    ...v,
                    renewals: v.renewals.map((x, j) =>
                      j === i ? e.target.value : x
                    ),
                  })
                }
                className={inputClass}
              />
              <button
                type="button"
                aria-label={`Remove W-8BEN renewal ${i + 1}`}
                onClick={() =>
                  setV({
                    ...v,
                    renewals: v.renewals.filter((_, j) => j !== i),
                  })
                }
                className="px-3 py-2 text-xs rounded-lg bg-white/5 text-muted hover:text-white"
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setV({ ...v, renewals: [...v.renewals, ""] })}
            className="px-3 py-1.5 text-xs rounded-lg bg-white/5 text-muted hover:text-white"
          >
            Add renewal
          </button>
          <p className="text-xs text-muted mt-1">
            Add each new form you sign. US dividends paid after a form expires
            and before the next one count as pre-treaty.
          </p>
        </fieldset>
      )}
      {error && <p className="text-xs text-red-400 mt-3">{error}</p>}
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

type Mode = { kind: "none" } | { kind: "add" } | { kind: "edit"; name: string };

export default function AccountsEditor({
  editing,
  busy,
  run,
}: {
  editing: PortfolioEditing;
  busy: boolean;
  run: (save: () => Promise<void>, message: string) => Promise<boolean>;
}) {
  const { raw, update } = editing;
  const [mode, setMode] = useState<Mode>({ kind: "none" });
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const editingAccount =
    mode.kind === "edit"
      ? raw.accounts.find((a) => a.account_name === mode.name)
      : undefined;

  return (
    <section aria-labelledby="manage-accounts" className="mb-10">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <h2 id="manage-accounts" className="text-lg font-semibold text-white">
            Accounts
          </h2>
          <p className="text-sm text-muted mt-1">
            Cash balances are not changed by transactions; update them here.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMode({ kind: "add" })}
          disabled={mode.kind !== "none"}
          className="px-4 py-2 text-sm rounded-lg bg-white/5 text-white hover:bg-white/10 disabled:opacity-50"
        >
          Add account
        </button>
      </div>

      {mode.kind === "add" && (
        <AccountForm
          initial={EMPTY}
          title="Add account"
          submitLabel="Add"
          busy={busy}
          onCancel={() => setMode({ kind: "none" })}
          onSubmit={async (s) => {
            const ok = await run(
              () => update((p) => addAccount(p, s)),
              `Added account ${s.account_name}.`
            );
            if (ok) setMode({ kind: "none" });
            return ok;
          }}
        />
      )}
      {mode.kind === "edit" && editingAccount && (
        <AccountForm
          key={mode.name}
          initial={fromAccount(editingAccount)}
          title={`Edit account ${mode.name}`}
          submitLabel="Save changes"
          busy={busy}
          onCancel={() => setMode({ kind: "none" })}
          onSubmit={async (s) => {
            const name = mode.name;
            const ok = await run(
              () => update((p) => updateAccount(p, name, s)),
              `Saved account ${s.account_name}.`
            );
            if (ok) setMode({ kind: "none" });
            return ok;
          }}
        />
      )}

      <div className="bg-card rounded-xl border border-white/5 overflow-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-white/10 text-xs text-muted uppercase tracking-wide">
              <th className="py-2 px-3">Account</th>
              <th className="py-2 px-3">Currency</th>
              <th className="py-2 px-3 text-right">Cash</th>
              <th className="py-2 px-3">W-8BEN</th>
              <th className="py-2 px-3">Dividend fee</th>
              <th className="py-2 px-3 text-right">Transactions</th>
              <th className="py-2 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {raw.accounts.map((a) => (
              <tr
                key={a.account_name}
                className="border-b border-white/5 text-sm"
              >
                <td className="py-2 px-3 text-white font-medium">
                  {a.account_name}
                </td>
                <td className="py-2 px-3 text-muted">{a.currency}</td>
                <td className="py-2 px-3 text-right">
                  {formatCurrency(a.cash, a.currency)}
                </td>
                <td className="py-2 px-3 text-muted">
                  {a.w_8ben_activated_at
                    ? formatDateStr(a.w_8ben_activated_at) +
                      (a.w_8ben_renewed_at?.length
                        ? `, renewed ${formatDateStr(a.w_8ben_renewed_at[a.w_8ben_renewed_at.length - 1]!)}`
                        : "")
                    : raw.w_8ben_activated_at
                      ? "Portfolio default"
                      : "—"}
                </td>
                <td className="py-2 px-3 text-muted">
                  {a.dividend_fee === "commission"
                    ? "Broker commission"
                    : "Tax withheld"}
                </td>
                <td className="py-2 px-3 text-right text-muted">
                  {a.transactions.length}
                </td>
                <td className="py-2 px-3 text-right whitespace-nowrap">
                  {confirmDelete === a.account_name ? (
                    <span className="inline-flex items-center gap-2">
                      <span className="text-xs text-muted">Delete?</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          const ok = await run(
                            () =>
                              update((p) => deleteAccount(p, a.account_name)),
                            `Deleted account ${a.account_name}.`
                          );
                          if (ok) setConfirmDelete(null);
                        }}
                        className="px-2 py-1 text-xs rounded bg-red-600 text-white hover:bg-red-500 disabled:opacity-50"
                        aria-label={`Confirm delete account ${a.account_name}`}
                      >
                        Yes, delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(null)}
                        className="px-2 py-1 text-xs rounded bg-white/5 text-muted hover:text-white"
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <span className="inline-flex gap-2">
                      <button
                        type="button"
                        disabled={mode.kind !== "none"}
                        onClick={() =>
                          setMode({ kind: "edit", name: a.account_name })
                        }
                        className="px-2 py-1 text-xs rounded bg-white/5 text-white hover:bg-white/10 disabled:opacity-40"
                        aria-label={`Edit account ${a.account_name}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={
                          mode.kind !== "none" || a.transactions.length > 0
                        }
                        title={
                          a.transactions.length > 0
                            ? "Only accounts without transactions can be deleted"
                            : undefined
                        }
                        onClick={() => setConfirmDelete(a.account_name)}
                        className="px-2 py-1 text-xs rounded bg-white/5 text-red-300 hover:bg-red-500/20 disabled:opacity-40"
                        aria-label={`Delete account ${a.account_name}`}
                      >
                        Delete
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
