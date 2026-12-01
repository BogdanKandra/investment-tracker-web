import { useEffect, useMemo, useState } from "react";
import { getCachedPeak, loadPeaks } from "../api/peakCache";
import type { YearPeak } from "../data/insights/peakDistance";

export interface YearPeaks {
  /** Peak per symbol: null when its history could not be loaded, absent while loading. */
  peaks: Map<string, YearPeak | null>;
  loading: boolean;
  /** Symbols whose history could not be loaded. */
  missing: string[];
}

/**
 * 52-week peaks of the given symbols, from the shared cache. Fetches only
 * while `enabled`, so a page loads a year of history per symbol only when
 * the peaks are shown.
 */
export function useYearPeaks(
  symbols: readonly string[],
  enabled: boolean
): YearPeaks {
  const key = useMemo(() => [...new Set(symbols)].sort().join("|"), [symbols]);
  // Bumped when a fetch completes, to re-read the cache.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const wanted = key ? key.split("|") : [];
    const pending = wanted.filter((s) => !getCachedPeak(s));
    if (pending.length === 0) return;
    let cancelled = false;
    loadPeaks(pending).then(() => {
      if (!cancelled) setVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [key, enabled]);

  return useMemo(() => {
    const wanted = key ? key.split("|") : [];
    const peaks = new Map<string, YearPeak | null>();
    const missing: string[] = [];
    let loading = false;
    for (const s of wanted) {
      const entry = getCachedPeak(s);
      if (!entry) loading = true;
      else {
        peaks.set(s, entry.peak);
        if (!entry.peak) missing.push(s);
      }
    }
    return { peaks, loading: enabled && loading, missing };
    // `version` re-reads the module-level cache after a fetch completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version, enabled]);
}
