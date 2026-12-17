import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useYearPeaks } from "./useYearPeaks";
import { mockFetch } from "../test/mockFetch";

describe("useYearPeaks", () => {
  // The mocked history is from October 2026; a 1-year range keeps it then.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 30));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fetches nothing while disabled", () => {
    const fetch = mockFetch();
    const { result } = renderHook(() => useYearPeaks(["AAA"], false));
    expect(fetch).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.peaks.size).toBe(0);
  });

  it("loads the highest high, and reports symbols without history", async () => {
    // Bars: 01-10-2026 (high 200), 02-10, 03-10 (close = price 150).
    const fetch = mockFetch({ highs: { AAA: 200 } });
    const { result } = renderHook(() => useYearPeaks(["AAA", "CCC"], true));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.peaks.get("AAA")).toEqual({
      peak: 200,
      peakDate: "2026-10-01",
    });
    expect(result.current.peaks.get("CCC")).toBeNull();
    expect(result.current.missing).toEqual(["CCC"]);
    expect(String(fetch.mock.calls[0]![0])).toContain("range=1y&interval=1d");

    // Cached: a second hook does not fetch again.
    const calls = fetch.mock.calls.length;
    const again = renderHook(() => useYearPeaks(["AAA"], true));
    expect(again.result.current.loading).toBe(false);
    expect(fetch.mock.calls.length).toBe(calls);
  });
});
