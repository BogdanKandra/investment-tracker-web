import type { RawPortfolio } from "../data/rawPortfolio";

/** Client for the dev server's /api/portfolio (see vite/portfolioApi.ts). */

export interface PortfolioFile {
  /** File name on disk, e.g. "portfolio.json". */
  file: string;
  /** Content hash; sent back on save to detect changes made on disk. */
  version: string;
  data: RawPortfolio;
}

export class PortfolioSaveError extends Error {
  readonly status: number;
  readonly problems: string[];
  constructor(message: string, status: number, problems: string[] = []) {
    super(message);
    this.name = "PortfolioSaveError";
    this.status = status;
    this.problems = problems;
  }
}

const URL = "/api/portfolio";

const isJson = (res: Response) =>
  (res.headers.get("content-type") ?? "").includes("application/json");

/**
 * Reads the portfolio file through the dev server. Returns null when there is
 * no API (static hosting, which may answer with index.html instead).
 */
export async function fetchPortfolioFile(): Promise<PortfolioFile | null> {
  try {
    const res = await fetch(URL, { cache: "no-store" });
    if (!res.ok || !isJson(res)) return null;
    return (await res.json()) as PortfolioFile;
  } catch {
    return null;
  }
}

/** Writes the portfolio; throws PortfolioSaveError with the server's reason. */
export async function savePortfolioFile(
  data: RawPortfolio,
  version: string
): Promise<{ file: string; version: string }> {
  const res = await fetch(URL, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version, data }),
  });
  const body = isJson(res) ? await res.json() : {};
  if (!res.ok) {
    throw new PortfolioSaveError(
      body.error ?? `Saving failed (HTTP ${res.status}).`,
      res.status,
      body.problems ?? []
    );
  }
  return body as { file: string; version: string };
}
