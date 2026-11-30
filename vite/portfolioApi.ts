import type { Connect, Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import {
  PortfolioValidationError,
  validatePortfolio,
} from "../src/data/validatePortfolio";

/**
 * Local read/write API for data/portfolio.json, used by the Manage page.
 * It runs inside `vite dev` and `vite preview` only; a static build has no
 * server, so the page is read-only there.
 *
 *   GET /api/portfolio  -> { file, version, data }
 *   PUT /api/portfolio  <- { version, data }  -> { file, version }
 *
 * `version` is a hash of the file's content: a PUT is refused (409) if the
 * file changed on disk since it was read, so hand edits aren't overwritten.
 */

export interface PortfolioApiOptions {
  /** Folder holding portfolio.json / portfolio_test.json. */
  dataDir: string;
  /** Backups of previous versions to keep in <dataDir>/backups. */
  maxBackups?: number;
}

export interface ApiRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  body?: string;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

const REAL = "portfolio.json";
const TEST = "portfolio_test.json";

const hash = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

/** The file the app reads: the real portfolio if present, else the test one. */
function sourceFile(dataDir: string): string | null {
  if (existsSync(join(dataDir, REAL))) return REAL;
  if (existsSync(join(dataDir, TEST))) return TEST;
  return null;
}

function header(req: ApiRequest, name: string): string {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

async function backup(dataDir: string, maxBackups: number) {
  const current = join(dataDir, REAL);
  if (!existsSync(current)) return;
  const dir = join(dataDir, "backups");
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await copyFile(current, join(dir, `portfolio-${stamp}.json`));
  const old = (await readdir(dir))
    .filter((f) => /^portfolio-.*\.json$/.test(f))
    .sort()
    .slice(0, -maxBackups);
  await Promise.all(old.map((f) => unlink(join(dir, f))));
}

export async function handlePortfolioRequest(
  req: ApiRequest,
  { dataDir, maxBackups = 20 }: PortfolioApiOptions
): Promise<ApiResponse> {
  const file = sourceFile(dataDir);

  if (req.method === "GET") {
    if (!file) return { status: 404, body: { error: "No portfolio file." } };
    const text = await readFile(join(dataDir, file), "utf8");
    return {
      status: 200,
      body: { file, version: hash(text), data: JSON.parse(text) },
    };
  }

  if (req.method !== "PUT") {
    return { status: 405, body: { error: "Use GET or PUT." } };
  }
  // Browsers send this header; only the app's own page may write.
  if (header(req, "sec-fetch-site") === "cross-site") {
    return { status: 403, body: { error: "Cross-site requests are refused." } };
  }
  if (!header(req, "content-type").startsWith("application/json")) {
    return { status: 415, body: { error: "Send JSON." } };
  }

  let payload: { version?: unknown; data?: unknown };
  try {
    payload = JSON.parse(req.body ?? "");
  } catch {
    return { status: 400, body: { error: "Body is not valid JSON." } };
  }

  try {
    validatePortfolio(payload.data);
  } catch (e) {
    if (e instanceof PortfolioValidationError) {
      return { status: 400, body: { error: e.message, problems: e.problems } };
    }
    throw e;
  }

  const currentText = file ? await readFile(join(dataDir, file), "utf8") : null;
  if (currentText !== null && payload.version !== hash(currentText)) {
    return {
      status: 409,
      body: {
        error:
          "The portfolio file changed on disk since it was loaded. Reload the page and try again.",
      },
    };
  }

  // Same layout as the hand-edited file: 4-space indent, its line endings.
  const eol = currentText?.includes("\r\n") ? "\r\n" : "\n";
  const text = (JSON.stringify(payload.data, null, 4) + "\n").replace(
    /\n/g,
    eol
  );

  await backup(dataDir, maxBackups);
  const target = join(dataDir, REAL);
  const tmp = `${target}.tmp`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, target); // atomic replace
  return { status: 200, body: { file: REAL, version: hash(text) } };
}

const MAX_BODY = 20 * 1024 * 1024;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) reject(new Error("Body too large"));
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function middleware(options: PortfolioApiOptions): Connect.NextHandleFunction {
  return (req: IncomingMessage, res: ServerResponse) => {
    const run = async () => {
      const body = req.method === "PUT" ? await readBody(req) : undefined;
      return handlePortfolioRequest(
        { method: req.method ?? "GET", headers: req.headers, body },
        options
      );
    };
    run()
      .catch((e: unknown) => ({
        status: 500,
        body: { error: e instanceof Error ? e.message : String(e) },
      }))
      .then(({ status, body }) => {
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(JSON.stringify(body));
      });
  };
}

export function portfolioApi(options: PortfolioApiOptions): Plugin {
  return {
    name: "portfolio-api",
    // The app reads the portfolio through the API in dev, so a save must not
    // trigger a reload of the bundled copy.
    config: () => ({ server: { watch: { ignored: ["**/data/**"] } } }),
    configureServer(server) {
      server.middlewares.use("/api/portfolio", middleware(options));
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/portfolio", middleware(options));
    },
  };
}
