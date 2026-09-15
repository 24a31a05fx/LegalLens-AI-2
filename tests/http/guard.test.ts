import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  HttpError,
  assertContentLength,
  assertSameOrigin,
  clientAddress,
  jsonError,
  readJson,
} from "@/lib/http/guard";

const request = (headers: Record<string, string>, body?: string) =>
  new Request("https://app.example/api/x", { method: "POST", headers, body });

describe("assertSameOrigin", () => {
  it("accepts same-origin and direct navigations via sec-fetch-site", () => {
    expect(() => assertSameOrigin(request({ "sec-fetch-site": "same-origin" }))).not.toThrow();
    expect(() => assertSameOrigin(request({ "sec-fetch-site": "none" }))).not.toThrow();
  });

  it("accepts a matching Origin header when Sec-Fetch-Site is absent", () => {
    expect(() =>
      assertSameOrigin(request({ origin: "https://app.example", host: "app.example" })),
    ).not.toThrow();
  });

  it("rejects cross-site callers and missing or unparsable origins", () => {
    expect(() => assertSameOrigin(request({ "sec-fetch-site": "cross-site" }))).toThrow(HttpError);
    expect(() => assertSameOrigin(request({ origin: "not a url", host: "app.example" }))).toThrow(
      HttpError,
    );
    expect(() => assertSameOrigin(request({}))).toThrow(HttpError);
  });

  it("rejects origin with mismatched scheme (http vs https)", () => {
    expect(() =>
      assertSameOrigin(request({ origin: "http://app.example", host: "app.example" })),
    ).toThrow("forbidden_origin");
  });

  it("rejects origin with mismatched host", () => {
    expect(() =>
      assertSameOrigin(request({ origin: "https://evil.example", host: "app.example" })),
    ).toThrow("forbidden_origin");
  });

  it("rejects origin with mismatched port", () => {
    expect(() =>
      assertSameOrigin(request({ origin: "https://app.example:8443", host: "app.example" })),
    ).toThrow("forbidden_origin");
  });

  it("does not allow forged X-Forwarded-Host to influence expected origin in direct/untrusted deployment", () => {
    const forgedHostReq = new Request("https://app.example/api/x", {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "x-forwarded-host": "attacker.example",
        host: "app.example",
      },
    });
    expect(() => assertSameOrigin(forgedHostReq, { trustProxyHops: 0 })).toThrow(
      "forbidden_origin",
    );
  });

  it("does not allow forged X-Forwarded-Proto to influence expected origin in direct/untrusted deployment", () => {
    const forgedProtoReq = new Request("https://app.example/api/x", {
      method: "POST",
      headers: {
        origin: "http://app.example",
        "x-forwarded-proto": "http",
        host: "app.example",
      },
    });
    expect(() => assertSameOrigin(forgedProtoReq, { trustProxyHops: 0 })).toThrow(
      "forbidden_origin",
    );
  });

  it("rejects request when Sec-Fetch-Site is missing and forged forwarding headers do not match actual origin", () => {
    const forgedHeadersReq = new Request("https://app.example/api/x", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "https",
        host: "app.example",
      },
    });
    expect(() => assertSameOrigin(forgedHeadersReq)).toThrow("forbidden_origin");
  });

  it("respects valid forwarded headers when trusted reverse proxy is configured", () => {
    const proxiedReq = new Request("http://internal-host/api/x", {
      method: "POST",
      headers: {
        origin: "https://custom.example",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "custom.example",
      },
    });
    expect(() => assertSameOrigin(proxiedReq, { trustProxyHops: 1 })).not.toThrow();

    const prevHops = process.env.TRUST_PROXY_HOPS;
    process.env.TRUST_PROXY_HOPS = "1";
    try {
      expect(() => assertSameOrigin(proxiedReq)).not.toThrow();
    } finally {
      if (prevHops === undefined) delete process.env.TRUST_PROXY_HOPS;
      else process.env.TRUST_PROXY_HOPS = prevHops;
    }

    const wrongProtoReq = new Request("http://internal-host/api/x", {
      method: "POST",
      headers: {
        origin: "http://custom.example",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "custom.example",
      },
    });
    expect(() => assertSameOrigin(wrongProtoReq, { trustProxyHops: 1 })).toThrow(
      "forbidden_origin",
    );
  });

  it("respects valid forwarded headers under Vercel/platform configuration", () => {
    const proxiedReq = new Request("http://internal-host/api/x", {
      method: "POST",
      headers: {
        origin: "https://custom.example",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "custom.example",
      },
    });
    expect(() =>
      assertSameOrigin(proxiedReq, { trustedPlatformHeader: "x-real-ip" }),
    ).not.toThrow();

    const prevVercel = process.env.VERCEL;
    process.env.VERCEL = "1";
    try {
      expect(() => assertSameOrigin(proxiedReq)).not.toThrow();
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }
  });

  it("falls back to host header when x-forwarded-host is absent", () => {
    const req = new Request("https://internal.local/api", {
      headers: {
        origin: "https://app.example",
        host: "app.example",
      },
    });
    expect(() => assertSameOrigin(req)).not.toThrow();
  });

  it("falls back to request URL host when neither x-forwarded-host nor host header is present", () => {
    const req = request({ origin: "https://app.example" });
    expect(() => assertSameOrigin(req)).not.toThrow();
  });
});

describe("assertContentLength and readJson UTF-8 byte measurement", () => {
  const schema = z.object({ text: z.string().min(1) });

  it("rejects declared oversized bodies via Content-Length header", () => {
    expect(() => assertContentLength(request({ "content-length": "999" }), 10)).toThrow(
      "payload_too_large",
    );
  });

  it("rejects ASCII bodies that exceed byte limits", async () => {
    await expect(
      readJson(request({}, JSON.stringify({ text: "x".repeat(50) })), schema, 10),
    ).rejects.toMatchObject({ status: 413 });
  });

  it("rejects multibyte Hindi characters where character length <= limit but UTF-8 byte length > limit", async () => {
    // "नमस्ते" is 6 JS characters, but 18 UTF-8 bytes.
    // JSON wrapper: `{"text":"नमस्ते"}` = 10 chars wrapper + 6 chars text = 16 chars total.
    // In bytes: 10 + 18 = 28 bytes!
    const hindiPayload = JSON.stringify({ text: "नमस्ते" });
    expect(hindiPayload.length).toBeLessThan(30);

    // Limit set to 20 bytes (greater than character length 16, but less than byte length 28)
    await expect(readJson(request({}, hindiPayload), schema, 20)).rejects.toMatchObject({
      status: 413,
      code: "payload_too_large",
    });
  });

  it("rejects 4-byte emojis when byte limit is exceeded", async () => {
    // "⚖️✨📜🛡️"
    const emojiPayload = JSON.stringify({ text: "⚖️✨📜🛡️" });
    const byteLen = new TextEncoder().encode(emojiPayload).byteLength;
    // Set limit to 1 byte below actual byte length
    await expect(readJson(request({}, emojiPayload), schema, byteLen - 1)).rejects.toMatchObject({
      status: 413,
      code: "payload_too_large",
    });
  });

  it("accepts payload exactly at byte limit", async () => {
    const payload = JSON.stringify({ text: "hello" });
    const exactBytes = new TextEncoder().encode(payload).byteLength;
    await expect(readJson(request({}, payload), schema, exactBytes)).resolves.toEqual({
      text: "hello",
    });
  });

  it("rejects payload 1 byte over byte limit", async () => {
    const payload = JSON.stringify({ text: "hello" });
    const exactBytes = new TextEncoder().encode(payload).byteLength;
    await expect(readJson(request({}, payload), schema, exactBytes - 1)).rejects.toMatchObject({
      status: 413,
      code: "payload_too_large",
    });
  });

  it("rejects malformed JSON and schema violations with 400", async () => {
    await expect(readJson(request({}, "{oops"), schema, 1000)).rejects.toMatchObject({
      status: 400,
      code: "invalid_json",
    });
    await expect(
      readJson(request({}, JSON.stringify({ text: "" })), schema, 1000),
    ).rejects.toMatchObject({
      status: 400,
      code: "invalid_request",
    });
  });
});

describe("clientAddress and deployment-aware rate limiting", () => {
  it("returns unknown for direct requests with missing forwarding headers", () => {
    // missing headers
    expect(clientAddress(request({}))).toBe("unknown");
  });

  it("does not trust forwarding headers in untrusted environment", () => {
    // untrusted proxy / attacker-controlled XFF
    const req = request({ "x-forwarded-for": "203.0.113.195" });
    expect(clientAddress(req, { trustProxyHops: 0 })).toBe("unknown");

    const spoofedReq = request({
      "x-forwarded-for": "198.51.100.1, 198.51.100.2",
      "x-real-ip": "198.51.100.3",
    });
    expect(clientAddress(spoofedReq, { trustProxyHops: 0 })).toBe("unknown");
  });

  it("resolves valid client IP when trusted proxy is configured", () => {
    // valid trusted proxy
    const req = request({ "x-forwarded-for": "203.0.113.195" });
    expect(clientAddress(req, { trustProxyHops: 1 })).toBe("203.0.113.195");
  });

  it("resolves the genuine client IP from multiple X-Forwarded-For entries based on hop count", () => {
    // multiple X-Forwarded-For entries: attacker sent "1.1.1.1", proxy appended "203.0.113.195"
    const req = request({ "x-forwarded-for": "1.1.1.1, 203.0.113.195" });
    // 1 hop -> proxy added client IP at end
    expect(clientAddress(req, { trustProxyHops: 1 })).toBe("203.0.113.195");

    // 2 hops -> CDN (hop 2) + reverse proxy (hop 1)
    const twoHopsReq = request({ "x-forwarded-for": "1.1.1.1, 203.0.113.55, 10.0.0.1" });
    expect(clientAddress(twoHopsReq, { trustProxyHops: 2 })).toBe("203.0.113.55");
  });

  it("prevents attacker-controlled X-Forwarded-For from spoofing client address", () => {
    // attacker sets x-forwarded-for to spoof another IP, but trusted hop takes proxy-appended IP
    const req = request({ "x-forwarded-for": "8.8.8.8, 203.0.113.99" });
    expect(clientAddress(req, { trustProxyHops: 1 })).toBe("203.0.113.99");
  });

  it("prefers platform-guaranteed header when configured", () => {
    // e.g. Vercel environment where x-real-ip is overwritten by platform
    const req = request({
      "x-real-ip": "203.0.113.10",
      "x-forwarded-for": "1.2.3.4, 5.6.7.8",
    });
    expect(clientAddress(req, { trustedPlatformHeader: "x-real-ip", trustProxyHops: 1 })).toBe(
      "203.0.113.10",
    );
  });

  it("handles conflicting x-real-ip and x-forwarded-for based on trust configuration", () => {
    const conflictingReq = request({
      "x-real-ip": "203.0.113.10",
      "x-forwarded-for": "198.51.100.25",
    });
    // With platform header configured, x-real-ip wins
    expect(clientAddress(conflictingReq, { trustedPlatformHeader: "x-real-ip" })).toBe(
      "203.0.113.10",
    );
    // With only proxy hops configured, x-forwarded-for hop wins
    expect(clientAddress(conflictingReq, { trustProxyHops: 1 })).toBe("198.51.100.25");
  });

  it("validates and accepts valid IPv6 addresses", () => {
    const ipv6Req = request({
      "x-forwarded-for": "2001:db8:85a3::8a2e:370:7334",
    });
    expect(clientAddress(ipv6Req, { trustProxyHops: 1 })).toBe("2001:db8:85a3::8a2e:370:7334");

    const loopbackReq = request({
      "x-forwarded-for": "::1",
    });
    expect(clientAddress(loopbackReq, { trustProxyHops: 1 })).toBe("::1");
  });

  it("rejects malformed IPv4 addresses", () => {
    expect(
      clientAddress(request({ "x-forwarded-for": "999.999.999.999" }), { trustProxyHops: 1 }),
    ).toBe("unknown");
    expect(clientAddress(request({ "x-forwarded-for": "1.2.3.4.5" }), { trustProxyHops: 1 })).toBe(
      "unknown",
    );
    expect(clientAddress(request({ "x-forwarded-for": "1.02.3.4" }), { trustProxyHops: 1 })).toBe(
      "unknown",
    );
    expect(clientAddress(request({ "x-forwarded-for": "1.2.3" }), { trustProxyHops: 1 })).toBe(
      "unknown",
    );
    expect(
      clientAddress(request({ "x-forwarded-for": "abc.def.ghi.jkl" }), { trustProxyHops: 1 }),
    ).toBe("unknown");
  });

  it("rejects malformed IPv6 addresses", () => {
    expect(
      clientAddress(request({ "x-forwarded-for": "2001:db8:::1" }), { trustProxyHops: 1 }),
    ).toBe("unknown");
    expect(clientAddress(request({ "x-forwarded-for": "fe80::1::2" }), { trustProxyHops: 1 })).toBe(
      "unknown",
    );
    expect(
      clientAddress(request({ "x-forwarded-for": "2001:xyz::1" }), { trustProxyHops: 1 }),
    ).toBe("unknown");
  });

  it("distinguishes configured trusted proxy vs untrusted proxy on same header input", () => {
    const req = request({ "x-forwarded-for": "203.0.113.42" });
    // Untrusted
    expect(clientAddress(req, { trustProxyHops: 0 })).toBe("unknown");
    // Trusted
    expect(clientAddress(req, { trustProxyHops: 1 })).toBe("203.0.113.42");
  });

  it("validates IPv4-mapped IPv6 addresses", () => {
    expect(
      clientAddress(request({ "x-forwarded-for": "::ffff:192.0.2.1" }), { trustProxyHops: 1 }),
    ).toBe("::ffff:192.0.2.1");
    expect(
      clientAddress(request({ "x-forwarded-for": "::192.0.2.1" }), { trustProxyHops: 1 }),
    ).toBe("::192.0.2.1");
    expect(
      clientAddress(request({ "x-forwarded-for": "::ffff:999.999.999.999" }), {
        trustProxyHops: 1,
      }),
    ).toBe("unknown");
    expect(
      clientAddress(request({ "x-forwarded-for": "invalid::prefix:192.0.2.1" }), {
        trustProxyHops: 1,
      }),
    ).toBe("unknown");
  });

  it("reads TRUST_PROXY_HOPS from environment variables", () => {
    const prev = process.env.TRUST_PROXY_HOPS;
    process.env.TRUST_PROXY_HOPS = "2";
    try {
      const req = request({ "x-forwarded-for": "198.51.100.1, 203.0.113.88, 10.0.0.1" });
      expect(clientAddress(req)).toBe("203.0.113.88");
    } finally {
      if (prev === undefined) {
        delete process.env.TRUST_PROXY_HOPS;
      } else {
        process.env.TRUST_PROXY_HOPS = prev;
      }
    }
  });

  it("handles invalid TRUST_PROXY_HOPS and TRUST_PROXY fallback", () => {
    const prevHops = process.env.TRUST_PROXY_HOPS;
    const prevProxy = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY_HOPS = "not-a-number";
    try {
      expect(clientAddress(request({ "x-forwarded-for": "203.0.113.50" }))).toBe("unknown");
    } finally {
      if (prevHops === undefined) delete process.env.TRUST_PROXY_HOPS;
      else process.env.TRUST_PROXY_HOPS = prevHops;
    }

    process.env.TRUST_PROXY = "true";
    try {
      expect(clientAddress(request({ "x-forwarded-for": "203.0.113.50" }))).toBe("203.0.113.50");
    } finally {
      if (prevProxy === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = prevProxy;
    }
  });

  it("handles missing or insufficient X-Forwarded-For entries when hops are configured", () => {
    // Missing xff with hops
    expect(clientAddress(request({}), { trustProxyHops: 1 })).toBe("unknown");
    // Insufficient hops: 5 hops required but only 1 entry provided
    expect(
      clientAddress(request({ "x-forwarded-for": "203.0.113.50" }), { trustProxyHops: 5 }),
    ).toBe("unknown");
  });

  it("handles missing or malformed platform headers gracefully", () => {
    // Header missing
    expect(clientAddress(request({}), { trustedPlatformHeader: "x-real-ip" })).toBe("unknown");
    // Header malformed
    expect(
      clientAddress(request({ "x-real-ip": "not-valid-ip" }), {
        trustedPlatformHeader: "x-real-ip",
      }),
    ).toBe("unknown");
  });

  it("uses Vercel platform environment fallback to x-real-ip", () => {
    const prevVercel = process.env.VERCEL;
    process.env.VERCEL = "1";
    try {
      const req = request({ "x-real-ip": "203.0.113.88" });
      expect(clientAddress(req)).toBe("203.0.113.88");
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }
  });

  it("rejects IPv6 addresses with malformed colons or excessive parts", () => {
    expect(
      clientAddress(request({ "x-forwarded-for": ":1:2:3:4:5:6:7" }), { trustProxyHops: 1 }),
    ).toBe("unknown");
    expect(
      clientAddress(request({ "x-forwarded-for": "1:2:3:4:5:6:7:" }), { trustProxyHops: 1 }),
    ).toBe("unknown");
    expect(
      clientAddress(request({ "x-forwarded-for": "1:2:3:4:5:6:7::8:9" }), { trustProxyHops: 1 }),
    ).toBe("unknown");
  });
});

describe("jsonError", () => {
  it("serialises HttpError with its status and hides other errors", async () => {
    const known = jsonError(new HttpError(429, "rate_limited", "Slow down."));
    expect(known.status).toBe(429);
    await expect(known.json()).resolves.toEqual({ error: "rate_limited", message: "Slow down." });

    const knownWithHeaders = jsonError(
      new HttpError(429, "rate_limited", "Slow down.", { "Retry-After": "60" }),
    );
    expect(knownWithHeaders.status).toBe(429);
    expect(knownWithHeaders.headers.get("Retry-After")).toBe("60");

    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const unknown = jsonError(new Error("secret detail"));
    expect(unknown.status).toBe(500);
    await expect(unknown.json()).resolves.toEqual({
      error: "internal_error",
      message: "Something went wrong.",
    });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
