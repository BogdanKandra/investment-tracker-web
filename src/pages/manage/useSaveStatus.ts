import { useCallback, useState } from "react";
import { PortfolioEditError } from "../../data/portfolioEdits";
import { PortfolioValidationError } from "../../data/validatePortfolio";
import { PortfolioSaveError } from "../../api/portfolioFile";

export type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; message: string }
  | { kind: "error"; message: string; problems: string[] };

/** A readable message (and any validation problems) for a failed save. */
export function describeSaveError(e: unknown): {
  message: string;
  problems: string[];
} {
  if (e instanceof PortfolioValidationError) {
    return {
      message: "The change would make the portfolio invalid:",
      problems: e.problems,
    };
  }
  if (e instanceof PortfolioSaveError) {
    return { message: e.message, problems: e.problems };
  }
  if (e instanceof PortfolioEditError || e instanceof Error) {
    return { message: e.message, problems: [] };
  }
  return { message: String(e), problems: [] };
}

/**
 * Runs a save and tracks its outcome for display. `run` resolves to true on
 * success, so a form can close only when its change was saved.
 */
export function useSaveStatus() {
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });

  const run = useCallback(
    async (save: () => Promise<void>, successMessage: string) => {
      setStatus({ kind: "saving" });
      try {
        await save();
        setStatus({ kind: "saved", message: successMessage });
        return true;
      } catch (e) {
        setStatus({ kind: "error", ...describeSaveError(e) });
        return false;
      }
    },
    []
  );

  return { status, run };
}
