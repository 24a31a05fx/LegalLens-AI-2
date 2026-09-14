import { describe, expect, it } from "vitest";
import { AI_RATE_LIMIT, RateLimiter } from "@/lib/http/rate-limit";

describe("RateLimiter", () => {
  it("allows up to the limit inside the window, then refuses", () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("a")).toBe(false);
    expect(limiter.allow("b")).toBe(true);
    now = 1001;
    expect(limiter.allow("a")).toBe(true);
  });

  it("prunes idle keys on a schedule rather than on every hit", () => {
    let now = 0;
    const limiter = new RateLimiter(1, 10, () => now);
    for (let i = 0; i < 50; i += 1) limiter.allow(`old${i}`);
    now = 100;
    for (let i = 0; i < 49; i += 1) limiter.allow(`new${i}`);
    expect(limiter.size).toBe(99);
    expect(limiter.allow("hundredth")).toBe(true);
    expect(limiter.size).toBe(50);
    expect(limiter.allow("old1")).toBe(true);
  });

  it("enforces maxEntries capacity and prefers evicting expired entries", () => {
    let now = 0;
    // maxEntries = 3
    const limiter = new RateLimiter(5, 100, () => now, 3);
    limiter.allow("client1");
    limiter.allow("client2");
    limiter.allow("client3");
    expect(limiter.size).toBe(3);

    // Advance time so client1 & client2 expire
    now = 150;
    // client4 exceeds capacity of 3; evict should remove expired entries
    limiter.allow("client4");
    expect(limiter.size).toBeLessThanOrEqual(3);
    // client4 is tracked
    expect(limiter.allow("client4")).toBe(true);
  });

  it("evicts oldest active entry when all entries are live during a key flood", () => {
    const now = 0;
    // maxEntries = 3, none expired
    const limiter = new RateLimiter(5, 1000, () => now, 3);
    limiter.allow("client1");
    limiter.allow("client2");
    limiter.allow("client3");
    expect(limiter.size).toBe(3);

    // client4 added while all are active -> client1 (oldest) evicted
    limiter.allow("client4");
    expect(limiter.size).toBe(3);

    // client1 was evicted, so it starts fresh if re-added
    expect(limiter.allow("client1")).toBe(true);
    expect(limiter.size).toBe(3);
  });

  it("strictly prevents memory growth beyond capacity during a flood of unique keys", () => {
    const now = 1000;
    const capacity = 5;
    // Limit = 2, window = 60s, maxEntries = 5
    const limiter = new RateLimiter(2, 60_000, () => now, capacity);

    // Flood 100 distinct client identifiers
    for (let i = 0; i < 100; i += 1) {
      limiter.allow(`attacker-ip-${i}`);
      // Internal map must never exceed capacity after any call
      expect(limiter.size).toBeLessThanOrEqual(capacity);
    }
    expect(limiter.size).toBe(capacity);

    // Verify the latest client retained still obeys standard rate limits
    const latest = "attacker-ip-99";
    expect(limiter.allow(latest)).toBe(true); // 2nd hit allowed (limit is 2)
    expect(limiter.allow(latest)).toBe(false); // 3rd hit rejected
    expect(limiter.size).toBe(capacity);
  });

  it("computes retryAfterSeconds based on oldest active hit in window", () => {
    let now = 10_000;
    const limiter = new RateLimiter(2, 60_000, () => now);
    limiter.allow("user1"); // at 10_000, expires at 70_000
    now = 20_000;
    limiter.allow("user1"); // at 20_000, expires at 80_000
    // At now = 25_000, 70_000 - 25_000 = 45_000 ms -> 45 seconds
    now = 25_000;
    expect(limiter.retryAfterSeconds("user1")).toBe(45);

    // When no hits exist for a key, returns full window in seconds
    expect(limiter.retryAfterSeconds("unknown-key")).toBe(60);
  });

  it("exposes the AI limit configuration", () => {
    expect(AI_RATE_LIMIT).toEqual({ limit: 10, windowMs: 60_000 });
  });
});

describe("RateLimiter.reset", () => {
  it("forgets every hit so a blocked caller is allowed again", () => {
    const limiter = new RateLimiter(1, 60_000, () => 1_000);
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("a")).toBe(false);
    limiter.reset();
    expect(limiter.allow("a")).toBe(true);
  });
});
