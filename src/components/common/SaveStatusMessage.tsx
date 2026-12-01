import type { SaveStatus } from "../../pages/manage/useSaveStatus";

/** The outcome of the last save: a confirmation, or why nothing was saved. */
export default function SaveStatusMessage({
  status,
  className = "mb-6",
}: {
  status: SaveStatus;
  className?: string;
}) {
  if (status.kind === "saved") {
    return (
      <div
        role="status"
        className={`${className} rounded-lg border border-green-500/40 bg-green-500/10 px-4 py-2 text-sm text-green-300`}
      >
        {status.message}
      </div>
    );
  }
  if (status.kind === "error") {
    return (
      <div
        role="alert"
        className={`${className} rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-300`}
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
