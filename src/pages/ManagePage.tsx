import { usePortfolio } from "../context/usePortfolio";
import AccountsEditor from "./manage/AccountsEditor";
import TransactionsEditor from "./manage/TransactionsEditor";
import { useSaveStatus, type SaveStatus } from "./manage/useSaveStatus";

function StatusMessage({ status }: { status: SaveStatus }) {
  if (status.kind === "saved") {
    return (
      <div
        role="status"
        className="mb-6 rounded-lg border border-green-500/40 bg-green-500/10 px-4 py-2 text-sm text-green-300"
      >
        {status.message}
      </div>
    );
  }
  if (status.kind === "error") {
    return (
      <div
        role="alert"
        className="mb-6 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-300"
      >
        <p>Not saved. {status.message}</p>
        {status.problems.length > 0 && (
          <ul className="list-disc ml-5 mt-1">
            {status.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  return null;
}

/**
 * Edits data/portfolio.json: transactions of every type and account
 * settings. Each change is validated and saved right away through the dev
 * server (vite/portfolioApi.ts), which keeps a backup of the previous file.
 */
export default function ManagePage() {
  const { editing } = usePortfolio();
  const { status, run } = useSaveStatus();
  const busy = status.kind === "saving";

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h1 className="text-2xl font-bold text-white">Manage Data</h1>
        {editing && (
          <div className="text-xs text-muted">
            Editing <span className="text-white">data/{editing.file}</span>
          </div>
        )}
      </div>
      <p className="text-sm text-muted mb-6">
        Add, edit and delete transactions and account settings. Every change is
        saved to the file immediately, and the previous version is kept in
        data/backups.
      </p>

      {!editing ? (
        <div
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          Editing needs the local dev server, which saves changes to
          data/portfolio.json. Run <code>npm run dev</code> (or{" "}
          <code>npm run preview</code>) and open this page there. This build is
          read-only.
        </div>
      ) : (
        <>
          <StatusMessage status={status} />
          <AccountsEditor editing={editing} busy={busy} run={run} />
          <TransactionsEditor editing={editing} busy={busy} run={run} />
        </>
      )}
    </div>
  );
}
