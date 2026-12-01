import type { PortfolioData } from "../types";
import type { RawPortfolio } from "./rawPortfolio";
import { validatePortfolio } from "./validatePortfolio";
import { fetchPortfolioFile } from "../api/portfolioFile";

type JsonModule = { default: unknown };

// import.meta.glob only includes files that exist at build time, so a fresh
// clone without the (gitignored) portfolio.json still builds and falls back to
// the test portfolio. A plain import() of a missing file fails the build.
//
// `vite build --mode demo` (npm run build:demo) leaves the real portfolio out
// of the build entirely: the condition is a constant, so the unused branch and
// its import are dropped. Use it for any build you publish.
const isDemo = import.meta.env.MODE === "demo";
const realPortfolio: Record<string, () => Promise<JsonModule>> = isDemo
  ? {}
  : import.meta.glob<JsonModule>("../../data/portfolio.json");
const testPortfolio = import.meta.glob<JsonModule>(
  "../../data/portfolio_test.json"
);

/** The file as on disk, plus what saving it needs. */
export interface EditablePortfolio {
  raw: RawPortfolio;
  version: string;
  file: string;
}

export interface LoadedPortfolio {
  portfolio: PortfolioData;
  /** Set when the dev server's API is available, i.e. edits can be saved. */
  editable: EditablePortfolio | null;
}

/**
 * Loads the portfolio. Under `vite dev` / `vite preview` it reads the file
 * through /api/portfolio (always fresh, and editable); otherwise it uses the
 * copy bundled at build time (read-only). Demo builds never use the API.
 */
export async function loadPortfolio(): Promise<LoadedPortfolio> {
  const file = isDemo ? null : await fetchPortfolioFile();
  if (file) {
    return {
      portfolio: validatePortfolio(file.data),
      editable: { raw: file.data, version: file.version, file: file.file },
    };
  }

  const load =
    Object.values(realPortfolio)[0] ?? Object.values(testPortfolio)[0];
  if (!load) {
    throw new Error(
      "No portfolio file found. Add data/portfolio.json or data/portfolio_test.json."
    );
  }
  const module = await load();
  return { portfolio: validatePortfolio(module.default), editable: null };
}
