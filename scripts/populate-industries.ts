/**
 * Fills in the required `sector` and `industry` fields of every Buy
 * transaction (former holdings included) in portfolio JSON files.
 *
 * Per symbol it uses, in order:
 *   1. the classification already on another Buy of that symbol in the file;
 *   2. fixed labels for crypto and ETFs (see src/data/industry.ts);
 *   3. Yahoo Finance's search endpoint (free, no key).
 * Symbols it can't resolve are listed at the end; fill those in by hand or
 * in the app's Manage Data page.
 *
 * A copy of each file goes to data/backups/ before it is rewritten.
 *
 * Usage:
 *   npm run populate-industries
 *   npm run populate-industries -- --dry-run
 *   npm run populate-industries -- data/portfolio_test.json
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "fs";
import { basename, dirname, join, resolve } from "path";
import {
  baseSymbol,
  classifyFromSearch,
  defaultClassification,
  yahooSearchPath,
  type Classification,
} from "../src/data/industry";

interface Transaction {
  type: string;
  symbol?: string;
  name?: string;
  sector?: string;
  industry?: string;
  [key: string]: unknown;
}

interface Portfolio {
  accounts: Array<{ transactions: Transaction[]; [key: string]: unknown }>;
  [key: string]: unknown;
}

const YAHOO = "https://query1.finance.yahoo.com";
const DELAY_MS = 500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const isClassified = (t: Transaction) =>
  typeof t.sector === "string" &&
  t.sector.trim() !== "" &&
  typeof t.industry === "string" &&
  t.industry.trim() !== "";

async function lookup(
  symbol: string,
  retried = false
): Promise<Classification | null> {
  const resp = await fetch(YAHOO + yahooSearchPath(symbol), {
    headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
  });
  if (resp.status === 429 && !retried) {
    console.log("    Rate limited, waiting 30s...");
    await sleep(30_000);
    return lookup(symbol, true);
  }
  if (!resp.ok) {
    console.log(`    ${symbol}: Yahoo returned ${resp.status}`);
    return null;
  }
  const match = classifyFromSearch(await resp.json(), symbol);
  return match && { sector: match.sector, industry: match.industry };
}

/** Sets sector and industry, placing them after `country` (or `note`). */
function withClassification(tx: Transaction, c: Classification): Transaction {
  const anchor = "country" in tx ? "country" : "note";
  const out = {} as Transaction;
  for (const [k, v] of Object.entries(tx)) {
    if (k === "sector" || k === "industry") continue;
    out[k] = v;
    if (k === anchor) {
      out.sector = c.sector;
      out.industry = c.industry;
    }
  }
  if (!("sector" in out)) {
    out.sector = c.sector;
    out.industry = c.industry;
  }
  return out;
}

function backup(filePath: string) {
  const dir = join(dirname(filePath), "backups");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const name = basename(filePath, ".json");
  const target = join(dir, `${name}-${stamp}.json`);
  copyFileSync(filePath, target);
  return target;
}

async function processFile(filePath: string, dryRun: boolean) {
  console.log(`\nProcessing: ${filePath}`);
  if (!existsSync(filePath)) {
    console.log("  Not found. Skipping.");
    return;
  }
  const text = readFileSync(filePath, "utf-8");
  const portfolio = JSON.parse(text) as Portfolio;
  const buys = portfolio.accounts.flatMap((a) =>
    a.transactions.filter((t) => t.type === "Buy" && t.symbol)
  );

  // Known classifications and names, per symbol.
  const known = new Map<string, Classification>();
  const names = new Map<string, string>();
  for (const t of buys) {
    if (t.name) names.set(t.symbol!, t.name);
    if (isClassified(t)) {
      known.set(t.symbol!, { sector: t.sector!, industry: t.industry! });
    }
  }
  const missing = [
    ...new Set(buys.filter((t) => !isClassified(t)).map((t) => t.symbol!)),
  ];
  if (missing.length === 0) {
    console.log("  Every Buy already has a sector and an industry.");
    return;
  }
  console.log(`  ${missing.length} symbols to classify...`);

  const resolved = new Map<string, Classification>();
  const failed: string[] = [];
  let lookups = 0;
  for (const symbol of missing) {
    let c = known.get(symbol) ?? null;
    let source = "file";
    if (!c) {
      c = defaultClassification(symbol, names.get(symbol) ?? "");
      source = "fixed label";
    }
    if (!c) {
      if (lookups++ > 0) await sleep(DELAY_MS);
      c = await lookup(symbol);
      source = "Yahoo";
    }
    if (c) {
      resolved.set(symbol, c);
      console.log(`    ${symbol} → ${c.sector} / ${c.industry} (${source})`);
    } else {
      failed.push(symbol);
    }
  }
  // Rights and the like (ETL.PA-DPS) take their security's classification.
  for (const symbol of [...failed]) {
    const base = baseSymbol(symbol);
    const c = base ? (resolved.get(base) ?? known.get(base)) : undefined;
    if (c) {
      resolved.set(symbol, c);
      failed.splice(failed.indexOf(symbol), 1);
      console.log(`    ${symbol} → ${c.sector} / ${c.industry} (from ${base})`);
    } else {
      console.log(`    ${symbol} → not found`);
    }
  }

  let updated = 0;
  for (const account of portfolio.accounts) {
    account.transactions = account.transactions.map((t) => {
      if (t.type !== "Buy" || !t.symbol || isClassified(t)) return t;
      const c = resolved.get(t.symbol);
      if (!c) return t;
      updated++;
      return withClassification(t, c);
    });
  }

  if (dryRun) {
    console.log(`  Dry run: would update ${updated} transactions.`);
  } else if (updated > 0) {
    console.log(`  Backup: ${backup(filePath)}`);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const out = (JSON.stringify(portfolio, null, 4) + "\n").replace(/\n/g, eol);
    writeFileSync(filePath, out, "utf-8");
    console.log(`  Updated ${updated} transactions.`);
  }
  if (failed.length > 0) {
    console.log(`  Could not resolve (fill in by hand): ${failed.join(", ")}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const files = args.filter((a) => a !== "--dry-run");
  const paths =
    files.length > 0
      ? files.map((f) => resolve(f))
      : [resolve("data/portfolio.json"), resolve("data/portfolio_test.json")];
  for (const p of paths) await processFile(p, dryRun);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
