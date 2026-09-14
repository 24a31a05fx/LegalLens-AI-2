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
  it("accepts same-origin and direct navigations", () => {
    expect(() => assertSameOrigin(request({ "sec-fetch-site": "same-origin" }))).not.toThrow();
    expect(() => assertSameOrigin(request({ "sec-fetch-site": "none" }))).not.toThrow();
  });

  it("accepts a matching Origin header when Sec-Fetch-Site is absent", () => {
    expect(() =>
      assertSameOrigin(request({ origin: "https://app.example", host: "app.example" })),
    ).not.toThrow();
  });

  it("rejects cross-site callers and unparsable origins", () => {
    expect(() => assertSameOrigin(request({ "sec-fetch-site": "cross-site" }))).toThrow(HttpError);
    expect(() =>
      assertSameOrigin(request({ origin: "https://evil.example", host: "app.example" })),
    ).toThrow("forbidden_origin");
    expect(() => assertSameOrigin(request({ origin: "not a url", host: "app.example" }))).toThrow(
      HttpError,
    );
    expect(() => assertSameOrigin(request({}))).toThrow(HttpError);
  });
});

describe("assertContentLength and readJson", () => {
  const schema = z.object({ text: z.string().min(1) });

  it("rejects declared and actual oversized bodies", async () => {
    expect(() => assertContentLength(request({ "content-length": "999" }), 10)).toThrow(
      "payload_too_large",
    );
    await expect(
      readJson(request({}, JSON.stringify({ text: "x".repeat(50) })), schema, 10),
    ).rejects.toMatchObject({ status: 413 });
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

  it("returns the validated body", async () => {
    await expect(
      readJson(request({}, JSON.stringify({ text: "ok" })), schema, 1000),
    ).resolves.toEqual({
      text: "ok",
    });
  });
});

describe("clientAddress", () => {
  it("resolves normal client addresses and prefers trusted proxy x-real-ip over x-forwarded-for", () => {
    // 1. Normal client address
    expect(clientAddress(request({ "x-real-ip": "203.0.113.195" }))).toBe("203.0.113.195");
    expect(clientAddress(request({ "x-forwarded-for": "198.51.100.25" }))).toBe("198.51.100.25");
  });

  it("handles IPv6 addresses properly", () => {
    // 2. IPv6
    expect(clientAddress(request({ "x-real-ip": "2001:db8:85a3::8a2e:370:7334" }))).toBe(
      "2001:db8:85a3::8a2e:370:7334",
    );
    expect(clientAddress(request({ "x-forwarded-for": "2001:db8::1, 10.0.0.1" }))).toBe(
      "2001:db8::1",
    );
  });

  it("returns unknown when forwarding headers are missing", () => {
    // 3. Missing forwarding headers
    expect(clientAddress(request({}))).toBe("unknown");
  });

  it("extracts the first address from multiple forwarded addresses", () => {
    // 4. Multiple forwarded addresses
    expect(
      clientAddress(request({ "x-forwarded-for": "203.0.113.195, 70.41.3.18, 150.172.238.178" })),
    ).toBe("203.0.113.195");
  });

  it("bounds oversized header values to 128 characters", () => {
    // 5. Oversized values
    const longIp = "1.2.3.4".repeat(50);
    const boundedReal = clientAddress(request({ "x-real-ip": longIp }));
    expect(boundedReal.length).toBe(128);
    const boundedForwarded = clientAddress(request({ "x-forwarded-for": longIp }));
    expect(boundedForwarded.length).toBe(128);
  });

  it("safely handles malformed and empty header values by falling back to unknown", () => {
    // 6. Malformed values
    expect(clientAddress(request({ "x-real-ip": "   " }))).toBe("unknown");
    expect(clientAddress(request({ "x-forwarded-for": "   " }))).toBe("unknown");
    expect(clientAddress(request({ "x-forwarded-for": ",,,," }))).toBe("unknown");
    expect(clientAddress(request({ "x-real-ip": "   ", "x-forwarded-for": "   " }))).toBe(
      "unknown",
    );
  });

  it("ignores spoofed x-forwarded-for headers when upstream trusted proxy sets x-real-ip", () => {
    // 7. Spoofed forwarding headers
    // An attacker sending fake x-forwarded-for cannot bypass rate limiting when the platform sets x-real-ip
    const spoofedRequest = request({
      "x-real-ip": "203.0.113.50",
      "x-forwarded-for": "10.0.0.1, 127.0.0.1, 192.168.1.1",
    });
    expect(clientAddress(spoofedRequest)).toBe("203.0.113.50");
  });

  it("falls back to x-forwarded-for when x-real-ip is absent or empty", () => {
    // 8. Trusted-proxy fallback behavior
    expect(clientAddress(request({ "x-real-ip": "", "x-forwarded-for": "198.51.100.2" }))).toBe(
      "198.51.100.2",
    );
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
