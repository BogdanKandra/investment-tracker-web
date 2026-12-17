import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handlePortfolioRequest } from "./portfolioApi";

const minimal = {
  updated_at: "01-01-2026",
  target_asset_class_distribution: { Stocks: 100 },
  accounts: [
    {
      account_name: "a",
      cash: 1.5,
      currency: "$",
      transactions: [
        {
          date: "01-01-2025",
          type: "Buy",
          symbol: "X",
          name: "X",
          shares: 1,
          price: 10.5,
          currency: "$",
          fee: 0,
          note: "",
          sector: "Technology",
          industry: "Software—Application",
        },
      ],
    },
  ],
  watchlist: [],
};

let dir: string;
const opts = () => ({ dataDir: dir, maxBackups: 2 });
const put = (body: unknown, headers: Record<string, string> = {}) =>
  handlePortfolioRequest(
    {
      method: "PUT",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    },
    opts()
  );
const get = () =>
  handlePortfolioRequest({ method: "GET", headers: {} }, opts());
const versionOf = async () =>
  ((await get()).body as { version: string }).version;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "portfolio-api-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("GET /api/portfolio", () => {
  it("returns the real portfolio with a content version", async () => {
    writeFileSync(join(dir, "portfolio.json"), JSON.stringify(minimal));
    writeFileSync(join(dir, "portfolio_test.json"), "{}");
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ file: "portfolio.json", data: minimal });
    expect((r.body as { version: string }).version).toMatch(/^[0-9a-f]{16}$/);
  });

  it("falls back to the test portfolio, then 404", async () => {
    writeFileSync(join(dir, "portfolio_test.json"), JSON.stringify(minimal));
    expect((await get()).body).toMatchObject({ file: "portfolio_test.json" });
    rmSync(join(dir, "portfolio_test.json"));
    expect((await get()).status).toBe(404);
  });
});

describe("PUT /api/portfolio", () => {
  beforeEach(() => {
    writeFileSync(
      join(dir, "portfolio.json"),
      JSON.stringify(minimal, null, 4) + "\n"
    );
  });

  it("validates, backs up and writes in the file's layout", async () => {
    const changed = { ...minimal, updated_at: "30-11-2026" };
    const r = await put({ version: await versionOf(), data: changed });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ file: "portfolio.json" });
    const text = readFileSync(join(dir, "portfolio.json"), "utf8");
    expect(text).toBe(JSON.stringify(changed, null, 4) + "\n");
    expect(readdirSync(join(dir, "backups"))).toHaveLength(1);
    // The returned version matches the new content.
    expect((r.body as { version: string }).version).toBe(await versionOf());
  });

  it("keeps CRLF line endings when the file uses them", async () => {
    writeFileSync(
      join(dir, "portfolio.json"),
      (JSON.stringify(minimal, null, 4) + "\n").replace(/\n/g, "\r\n")
    );
    await put({ version: await versionOf(), data: minimal });
    expect(readFileSync(join(dir, "portfolio.json"), "utf8")).toContain(
      '{\r\n    "updated_at"'
    );
  });

  it("keeps only the newest backups", async () => {
    for (let i = 0; i < 4; i++) {
      await put({
        version: await versionOf(),
        data: { ...minimal, updated_at: `0${i + 1}-01-2026` },
      });
    }
    expect(readdirSync(join(dir, "backups"))).toHaveLength(2);
  });

  it("refuses to overwrite a file changed on disk since it was read", async () => {
    const version = await versionOf();
    writeFileSync(
      join(dir, "portfolio.json"),
      JSON.stringify({ ...minimal, cash: 2 })
    );
    const r = await put({ version, data: minimal });
    expect(r.status).toBe(409);
    expect(
      JSON.parse(readFileSync(join(dir, "portfolio.json"), "utf8")).cash
    ).toBe(2);
  });

  it("rejects invalid data with the validator's problems, writing nothing", async () => {
    const before = readFileSync(join(dir, "portfolio.json"), "utf8");
    const bad = structuredClone(minimal);
    (bad.accounts[0]!.transactions[0] as Record<string, unknown>).price = "x";
    const r = await put({ version: await versionOf(), data: bad });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      problems: ["accounts[0].transactions[0].price: expected a number"],
    });
    expect(readFileSync(join(dir, "portfolio.json"), "utf8")).toBe(before);
  });

  it("refuses cross-site requests and non-JSON bodies", async () => {
    const v = await versionOf();
    expect(
      (
        await put(
          { version: v, data: minimal },
          { "sec-fetch-site": "cross-site" }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await put(
          { version: v, data: minimal },
          { "content-type": "text/plain" }
        )
      ).status
    ).toBe(415);
    const broken = await handlePortfolioRequest(
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: "{",
      },
      opts()
    );
    expect(broken.status).toBe(400);
    expect(
      (await handlePortfolioRequest({ method: "DELETE", headers: {} }, opts()))
        .status
    ).toBe(405);
  });

  it("creates portfolio.json when only the test file exists", async () => {
    rmSync(join(dir, "portfolio.json"));
    writeFileSync(join(dir, "portfolio_test.json"), JSON.stringify(minimal));
    const r = await put({ version: await versionOf(), data: minimal });
    expect(r.status).toBe(200);
    expect(
      JSON.parse(readFileSync(join(dir, "portfolio.json"), "utf8"))
    ).toEqual(minimal);
    // The test file is left alone.
    expect(
      JSON.parse(readFileSync(join(dir, "portfolio_test.json"), "utf8"))
    ).toEqual(minimal);
  });
});
