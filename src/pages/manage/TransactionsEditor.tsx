import { useMemo, useState } from "react";
import type { RawTransaction } from "../../data/rawPortfolio";
import type { PortfolioEditing } from "../../context/usePortfolio";
import {
  addTransaction,
  deleteTransaction,
  updateTransaction,
  type TransactionRef,
} from "../../data/portfolioEdits";
import { formatCurrency } from "../../utils/currency";
import { formatDateStr, parseDate } from "../../utils/dates";
import { formatShares } from "../../utils/numbers";
import TransactionForm from "./TransactionForm";
import {
  emptyForm,
  feeLabel,
  formFromRaw,
  formTypeOf,
  type FormType,
} from "./formModel";

type Mode =
  { kind: "none" } | { kind: "add" } | { kind: "edit"; ref: TransactionRef };

interface Row {
  ref: TransactionRef;
  tx: RawTransaction;
  dividendFee: "tax" | "commission" | undefined;
}

const TYPE_LABELS: Record<FormType, string> = {
  Buy: "Buy",
  Bonus: "Bonus shares",
  Sell: "Sell",
  Dividend: "Dividend",
  Interest: "Interest",
};
const typeLabel = (tx: RawTransaction) => TYPE_LABELS[formTypeOf(tx)];

const describe = (tx: RawTransaction) =>
  tx.type === "Interest"
    ? `${typeLabel(tx)} on ${formatDateStr(tx.date)}`
    : `${typeLabel(tx)} ${tx.symbol} on ${formatDateStr(tx.date)}`;

const selectClass =
  "bg-card border border-white/10 text-white text-sm rounded-lg px-3 py-2";

export default function TransactionsEditor({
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
  const [account, setAccount] = useState("__all__");
  const [type, setType] = useState<FormType | "__all__">("__all__");
  const [query, setQuery] = useState("");

  const rows = useMemo(() => {
    const all: Row[] = [];
    for (const a of raw.accounts) {
      a.transactions.forEach((tx, index) =>
        all.push({
          ref: { account: a.account_name, index },
          tx,
          dividendFee: a.dividend_fee,
        })
      );
    }
    const q = query.trim().toLowerCase();
    return all
      .filter((r) => account === "__all__" || r.ref.account === account)
      .filter((r) => type === "__all__" || formTypeOf(r.tx) === type)
      .filter(
        (r) =>
          !q ||
          [r.tx.symbol, r.tx.name, r.tx.note].some((s) =>
            (s ?? "").toLowerCase().includes(q)
          )
      )
      .sort(
        (a, b) =>
          parseDate(b.tx.date).getTime() - parseDate(a.tx.date).getTime() ||
          a.ref.account.localeCompare(b.ref.account) ||
          b.ref.index - a.ref.index
      );
  }, [raw, account, type, query]);

  const key = (ref: TransactionRef) => `${ref.account}#${ref.index}`;
  const editingTx =
    mode.kind === "edit"
      ? raw.accounts.find((a) => a.account_name === mode.ref.account)
          ?.transactions[mode.ref.index]
      : undefined;
  const defaultAccount =
    account !== "__all__"
      ? raw.accounts.find((a) => a.account_name === account)
      : raw.accounts[0];

  return (
    <section aria-labelledby="manage-transactions" className="mb-10">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <h2
          id="manage-transactions"
          className="text-lg font-semibold text-white"
        >
          Transactions
        </h2>
        <button
          type="button"
          onClick={() => {
            setMode({ kind: "add" });
            setConfirmDelete(null);
          }}
          disabled={mode.kind !== "none"}
          className="px-4 py-2 text-sm rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-500 disabled:opacity-50"
        >
          Add transaction
        </button>
      </div>

      {mode.kind === "add" && (
        <TransactionForm
          raw={raw}
          initial={emptyForm(defaultAccount)}
          title="Add transaction"
          submitLabel="Add"
          busy={busy}
          onCancel={() => setMode({ kind: "none" })}
          onSubmit={async (to, tx) => {
            const ok = await run(
              () => update((p) => addTransaction(p, to, tx)),
              `Added ${describe(tx)}.`
            );
            if (ok) setMode({ kind: "none" });
            return ok;
          }}
        />
      )}
      {mode.kind === "edit" && editingTx && (
        <TransactionForm
          key={key(mode.ref)}
          raw={raw}
          initial={formFromRaw(editingTx, mode.ref.account)}
          existing={editingTx}
          editingRef={mode.ref}
          title="Edit transaction"
          submitLabel="Save changes"
          busy={busy}
          onCancel={() => setMode({ kind: "none" })}
          onSubmit={async (to, tx) => {
            const ref = mode.ref;
            const ok = await run(
              () => update((p) => updateTransaction(p, ref, to, tx)),
              `Saved ${describe(tx)}.`
            );
            if (ok) setMode({ kind: "none" });
            return ok;
          }}
        />
      )}

      <div className="flex gap-3 mb-4 flex-wrap">
        <select
          aria-label="Filter by account"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          className={selectClass}
        >
          <option value="__all__">All accounts</option>
          {raw.accounts.map((a) => (
            <option key={a.account_name} value={a.account_name}>
              {a.account_name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by type"
          value={type}
          onChange={(e) => setType(e.target.value as FormType | "__all__")}
          className={selectClass}
        >
          <option value="__all__">All types</option>
          {(Object.keys(TYPE_LABELS) as FormType[]).map((t) => (
            <option key={t} value={t}>
              {TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <input
          type="search"
          aria-label="Search symbol, name or note"
          placeholder="Search…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={`${selectClass} placeholder-gray-500`}
        />
        <span className="text-sm text-muted self-center">
          {rows.length} transactions
        </span>
      </div>

      <div className="bg-card rounded-xl border border-white/5 overflow-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-white/10 text-xs text-muted uppercase tracking-wide">
              <th className="py-2 px-3">Date</th>
              <th className="py-2 px-3">Account</th>
              <th className="py-2 px-3">Type</th>
              <th className="py-2 px-3">Symbol</th>
              <th className="py-2 px-3">Note</th>
              <th className="py-2 px-3 text-right">Shares</th>
              <th className="py-2 px-3 text-right">Price / amount</th>
              <th className="py-2 px-3 text-right">Fee</th>
              <th className="py-2 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const k = key(r.ref);
              const isEditing = mode.kind === "edit" && key(mode.ref) === k;
              return (
                <tr
                  key={k}
                  className={`border-b border-white/5 text-sm ${
                    isEditing ? "bg-blue-500/10" : "hover:bg-white/5"
                  }`}
                >
                  <td className="py-2 px-3 text-white whitespace-nowrap">
                    {formatDateStr(r.tx.date)}
                  </td>
                  <td className="py-2 px-3 text-muted">{r.ref.account}</td>
                  <td className="py-2 px-3 text-white">{typeLabel(r.tx)}</td>
                  <td className="py-2 px-3 text-white font-medium">
                    {r.tx.symbol ?? "—"}
                  </td>
                  <td className="py-2 px-3 text-muted truncate max-w-[200px]">
                    {r.tx.note || "—"}
                  </td>
                  <td className="py-2 px-3 text-right">
                    {r.tx.shares !== undefined
                      ? formatShares(r.tx.shares)
                      : "—"}
                  </td>
                  <td className="py-2 px-3 text-right">
                    {formatCurrency(
                      r.tx.price ?? r.tx.amount ?? 0,
                      r.tx.currency
                    )}
                  </td>
                  <td
                    className="py-2 px-3 text-right text-muted"
                    title={feeLabel(r.tx.type, r.dividendFee)}
                  >
                    {r.tx.fee > 0
                      ? formatCurrency(r.tx.fee, r.tx.currency)
                      : "—"}
                  </td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    {confirmDelete === k ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="text-xs text-muted">Delete?</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            const ok = await run(
                              () => update((p) => deleteTransaction(p, r.ref)),
                              `Deleted ${describe(r.tx)}.`
                            );
                            if (ok) setConfirmDelete(null);
                          }}
                          className="px-2 py-1 text-xs rounded bg-red-600 text-white hover:bg-red-500 disabled:opacity-50"
                          aria-label={`Confirm delete ${describe(r.tx)}`}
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
                          onClick={() => {
                            setMode({ kind: "edit", ref: r.ref });
                            setConfirmDelete(null);
                          }}
                          className="px-2 py-1 text-xs rounded bg-white/5 text-white hover:bg-white/10 disabled:opacity-40"
                          aria-label={`Edit ${describe(r.tx)}`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={mode.kind !== "none"}
                          onClick={() => setConfirmDelete(k)}
                          className="px-2 py-1 text-xs rounded bg-white/5 text-red-300 hover:bg-red-500/20 disabled:opacity-40"
                          aria-label={`Delete ${describe(r.tx)}`}
                        >
                          Delete
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="text-center text-muted py-8 text-sm">
            No transactions match.
          </div>
        )}
      </div>
    </section>
  );
}
