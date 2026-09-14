/**
 * Sliding-window rate limiter kept in process memory.
 *
 * Each serverless instance keeps its own window, which is enough to blunt a
 * single abusive client without any shared store. Documented as a known
 * limitation in SECURITY.md.
 */
/** How many allowed hits go by between sweeps of idle keys. */
const PRUNE_EVERY = 100;

export const DEFAULT_MAX_ENTRIES = 5_000;

export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private sinceLastPrune = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxEntries: number = DEFAULT_MAX_ENTRIES,
  ) {}

  /** Record a hit and report whether the caller is still within the limit. */
  allow(key: string): boolean {
    const cutoff = this.now() - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((at) => at > cutoff);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(this.now());
    this.hits.set(key, recent);
    if (this.hits.size > this.maxEntries) {
      this.evict(cutoff);
    }
    this.prune(cutoff);
    return true;
  }

  /** Seconds until the oldest active hit expires, or the default window in seconds. */
  retryAfterSeconds(key: string): number {
    const cutoff = this.now() - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((at) => at > cutoff);
    const oldest = recent[0];
    if (oldest === undefined) return Math.ceil(this.windowMs / 1000);
    const msRemaining = oldest + this.windowMs - this.now();
    return Math.max(1, Math.ceil(msRemaining / 1000));
  }

  /** How many addresses are being tracked right now. */
  get size(): number {
    return this.hits.size;
  }

  /** Forget every hit. Tests use it between cases; production never needs it. */
  reset(): void {
    this.hits.clear();
  }

  /** Drop keys with no live hits, every so often, so a flood does not pay for a full sweep per request. */
  private prune(cutoff: number): void {
    this.sinceLastPrune += 1;
    if (this.sinceLastPrune < PRUNE_EVERY) return;
    this.sinceLastPrune = 0;
    for (const [key, times] of this.hits) {
      if (times.every((at) => at <= cutoff)) this.hits.delete(key);
    }
  }

  /** Evict an expired entry first; if none is expired, evict the oldest inserted key. */
  private evict(cutoff: number): void {
    for (const [key, times] of this.hits) {
      if (times.every((at) => at <= cutoff)) {
        this.hits.delete(key);
        return;
      }
    }
    const oldest = this.hits.keys().next().value as string;
    this.hits.delete(oldest);
  }
}

/** Ten AI-backed requests per minute per address. */
export const AI_RATE_LIMIT = { limit: 10, windowMs: 60_000 } as const;
