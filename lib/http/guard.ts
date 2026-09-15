import type { ZodType } from "zod";

/**
 * Request guards shared by every API route.
 *
 * Nothing here trusts the client: origin is checked, bodies are size-capped
 * before parsing, and every payload is validated against a schema.
 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
    readonly headers?: Record<string, string>,
  ) {
    super(message ?? code);
    this.name = "HttpError";
  }
}

function parseUrlSafe(raw: string | null): URL | null {
  if (!raw) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export interface ClientAddressOptions {
  trustedPlatformHeader?: string;
  trustProxyHops?: number;
}

export type DeploymentOptions = ClientAddressOptions;

function getDeploymentOptions(): ClientAddressOptions {
  const trustedPlatformHeader =
    process.env.TRUSTED_PLATFORM_HEADER || (process.env.VERCEL === "1" ? "x-real-ip" : undefined);
  let trustProxyHops = 0;
  if (process.env.TRUST_PROXY_HOPS) {
    const parsed = parseInt(process.env.TRUST_PROXY_HOPS, 10);
    trustProxyHops = Number.isNaN(parsed) || parsed < 0 ? 0 : parsed;
  } else if (process.env.TRUSTED_PROXY === "true" || process.env.TRUST_PROXY === "true") {
    trustProxyHops = 1;
  }
  return { trustedPlatformHeader, trustProxyHops };
}

function getExpectedOrigin(request: Request, reqUrl: URL, options?: ClientAddressOptions) {
  const opts = options ?? getDeploymentOptions();
  const trustForwarded = Boolean(
    opts.trustedPlatformHeader || (opts.trustProxyHops && opts.trustProxyHops > 0),
  );

  const proto = (
    (trustForwarded ? request.headers.get("x-forwarded-proto") : null) ||
    reqUrl.protocol.replace(/:$/, "")
  ).toLowerCase();
  const host = (
    (trustForwarded ? request.headers.get("x-forwarded-host") : null) ||
    request.headers.get("host") ||
    reqUrl.host
  ).toLowerCase();
  return { proto, host };
}

/** Only browsers on this site may call the API. */
export function assertSameOrigin(request: Request, options?: ClientAddressOptions): void {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return;
  if (site) throw new HttpError(403, "forbidden_origin");

  const originUrl = parseUrlSafe(request.headers.get("origin"));
  const reqUrl = parseUrlSafe(request.url);
  if (!originUrl || !reqUrl) throw new HttpError(403, "forbidden_origin");

  const expected = getExpectedOrigin(request, reqUrl, options);
  const originProto = originUrl.protocol.replace(/:$/, "").toLowerCase();
  const originHost = originUrl.host.toLowerCase();

  if (originProto !== expected.proto || originHost !== expected.host) {
    throw new HttpError(403, "forbidden_origin");
  }
}

/** Reject oversized bodies using the declared length before reading them. */
export function assertContentLength(request: Request, maxBytes: number): void {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new HttpError(413, "payload_too_large");
}

/** Parse and validate a JSON body, verifying size against actual UTF-8 byte length. */
export async function readJson<T>(
  request: Request,
  schema: ZodType<T>,
  maxBytes: number,
): Promise<T> {
  assertContentLength(request, maxBytes);
  const raw = await request.text();
  const byteLength = new TextEncoder().encode(raw).byteLength;
  if (byteLength > maxBytes) throw new HttpError(413, "payload_too_large");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "invalid_json");
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new HttpError(400, "invalid_request", result.error.issues[0]?.message);
  }
  return result.data;
}

/** Validate strict IPv4 dotted-quad syntax without leading zeroes or out-of-range octets. */
export function isValidIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false;
    if (part.length > 1 && part.startsWith("0")) return false;
    const num = Number(part);
    if (num < 0 || num > 255) return false;
  }
  return true;
}

function hasValidIpv6Colons(ip: string): boolean {
  if (!ip || ip.includes(":::")) return false;
  if (ip.startsWith(":") && !ip.startsWith("::")) return false;
  if (ip.endsWith(":") && !ip.endsWith("::")) return false;
  return (ip.match(/::/g) || []).length <= 1;
}

function checkIpv4Mapped(ip: string, lastColon: number): boolean | null {
  const potentialIpv4 = ip.slice(lastColon + 1);
  if (!potentialIpv4.includes(".")) return null;
  if (!isValidIpv4(potentialIpv4) || lastColon < 0) return false;
  const prefix = ip.slice(0, lastColon + 1);
  return isValidIpv6(prefix + "0");
}

/** Validate IPv6 syntax including compression (::), standard hex blocks, and IPv4-mapped forms. */
export function isValidIpv6(ip: string): boolean {
  if (!hasValidIpv6Colons(ip)) return false;

  const lastColon = ip.lastIndexOf(":");
  const mapped = checkIpv4Mapped(ip, lastColon);
  if (mapped !== null) return mapped;

  const doubleColon = ip.includes("::");
  const parts = ip.split(":");
  if (!doubleColon && parts.length !== 8) return false;
  if (doubleColon && parts.length > 8) return false;

  return parts.every((part) => part === "" || /^[0-9a-fA-F]{1,4}$/.test(part));
}

export function isValidIp(ip: string): boolean {
  return isValidIpv4(ip) || isValidIpv6(ip);
}

function extractProxyHop(xff: string | null, hops: number): string | null {
  if (!xff) return null;
  const parts = xff
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < hops) return null;
  const candidate = parts[parts.length - hops];
  return candidate && isValidIp(candidate) ? candidate : null;
}

/**
 * Determine the caller's address for rate limiting using a deployment-aware strategy:
 * 1. If a platform header is guaranteed by the hosting provider (e.g. VERCEL=1 with x-real-ip,
 *    or TRUSTED_PLATFORM_HEADER), prefer it when valid.
 * 2. If configured for trusted reverse-proxy hops (TRUST_PROXY_HOPS or TRUSTED_PROXY=true),
 *    extract the client IP from the trusted hop in X-Forwarded-For (from the right).
 * 3. If no trusted proxy topology is configured, do not trust client-supplied forwarding
 *    headers, falling back to "unknown" to prevent spoofed header bypass.
 */
export function clientAddress(request: Request, options?: ClientAddressOptions): string {
  const opts = options ?? getDeploymentOptions();

  // 1. Platform-guaranteed header (e.g. Vercel x-real-ip)
  if (opts.trustedPlatformHeader) {
    const raw = request.headers.get(opts.trustedPlatformHeader)?.trim();
    if (raw && isValidIp(raw)) return raw;
  }

  // 2. Configured trusted reverse proxy hops
  if (opts.trustProxyHops && opts.trustProxyHops > 0) {
    const candidate = extractProxyHop(request.headers.get("x-forwarded-for"), opts.trustProxyHops);
    if (candidate) return candidate;
  }

  return "unknown";
}

export function jsonError(error: unknown): Response {
  if (error instanceof HttpError) {
    return Response.json(
      { error: error.code, message: error.message },
      { status: error.status, headers: error.headers },
    );
  }
  console.error("unhandled api error", error);
  return Response.json(
    { error: "internal_error", message: "Something went wrong." },
    { status: 500 },
  );
}
