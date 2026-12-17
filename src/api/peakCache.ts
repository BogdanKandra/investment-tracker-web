import { fetchHistoricalData } from "./marketData";
import { yearPeak, type YearPeak } from "../data/insights/peakDistance";

/**
 * Shared cache of 52-week peaks (highest daily high over the last year),
 * like priceCache: entries expire after 5 minutes, a failed lookup is cached
 * as null, and requests in progress are shared. At most MAX_PARALLEL
 * history requests run at once, as each one is a year of daily bars.
 */

const TTL_MS = 5 * 60 * 1000;
const MAX_PARALLEL = 4;

interface Entry {
  peak: YearPeak | null;
  fetchedAt: number;
}

const cache = new Map<string, Entry>();
const inFlight = new Map<string, Promise<void>>();
let running = 0;
const queue: Array<() => void> = [];

function isFresh(entry: Entry | undefined, now: number): entry is Entry {
  return entry !== undefined && now - entry.fetchedAt < TTL_MS;
}

/** Cached entry for a symbol, or undefined if never fetched or expired. */
export function getCachedPeak(
  symbol: string,
  now = Date.now()
): Entry | undefined {
  const entry = cache.get(symbol);
  return isFresh(entry, now) ? entry : undefined;
}

/** Runs `task` once fewer than MAX_PARALLEL tasks are running. */
function limited<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      running++;
      task()
        .then(resolve, reject)
        .finally(() => {
          running--;
          queue.shift()?.();
        });
    };
    if (running < MAX_PARALLEL) start();
    else queue.push(start);
  });
}

/** Fetches the peaks of the given symbols that are not freshly cached. */
export async function loadPeaks(symbols: readonly string[]): Promise<void> {
  const now = Date.now();
  const pending = symbols.map((symbol) => {
    const existing = inFlight.get(symbol);
    if (existing) return existing;
    if (isFresh(cache.get(symbol), now)) return Promise.resolve();
    const request = limited(() => fetchHistoricalData(symbol, "1Y"))
      .catch(() => null)
      .then((bars) => {
        cache.set(symbol, {
          peak: bars ? yearPeak(bars) : null,
          fetchedAt: Date.now(),
        });
      })
      .finally(() => inFlight.delete(symbol));
    inFlight.set(symbol, request);
    return request;
  });
  await Promise.all(pending);
}

/** Empties the cache (used by tests). */
export function clearPeakCache(): void {
  cache.clear();
  inFlight.clear();
}
