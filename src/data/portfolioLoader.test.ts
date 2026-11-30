import { describe, expect, it, vi } from "vitest";
import { loadPortfolio } from "./portfolioLoader";
import { account, buy, portfolio, toRawPortfolio } from "../test/fixtures";

const raw = toRawPortfolio(
  portfolio([account("a", [buy("01-01-2025", "AAA", 1, 10)])])
);

describe("loadPortfolio", () => {
  it("reads the file through the dev server API when available, editable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ file: "portfolio.json", version: "abc", data: raw })
      )
    );
    const loaded = await loadPortfolio();
    expect(loaded.editable).toEqual({
      raw,
      version: "abc",
      file: "portfolio.json",
    });
    expect(loaded.portfolio.accounts[0]!.transactions[0]).toMatchObject({
      symbol: "AAA",
      commission: 0,
    });
  });

  it("falls back to the bundled file, read-only, without the API", async () => {
    // Static hosting may answer an unknown path with index.html.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } }))
    );
    const loaded = await loadPortfolio();
    expect(loaded.editable).toBeNull();
    expect(loaded.portfolio.accounts.length).toBeGreaterThan(0);
  });

  it("falls back when the request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      })
    );
    expect((await loadPortfolio()).editable).toBeNull();
  });
});
