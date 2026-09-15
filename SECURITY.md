# LegalLens AI Security Policy

## Threat model

The app handles documents people consider private, calls a paid-by-quota AI
provider, and fetches third-party statute text. The risks that matter are
document leakage, prompt injection through document content, abuse of the AI
quota, and the usual web application classes (XSS, clickjacking, CSRF).

## Controls

**Transport and headers**

- Content Security Policy with a per-request nonce, `strict-dynamic`, no
  `unsafe-inline` for scripts, `object-src 'none'`, `frame-ancestors 'none'`,
  `base-uri 'self'`, `form-action 'self'`, `upgrade-insecure-requests`
  (`proxy.ts`). Development adds `unsafe-eval` for React's debugging only.
- `Strict-Transport-Security` with preload, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`,
  restrictive `Permissions-Policy` (camera, microphone and payment off;
  geolocation allowed for this origin only, and only used after the user presses the location button), `Cross-Origin-Opener-Policy` and
  `Cross-Origin-Resource-Policy: same-origin`, no `X-Powered-By`
  (`next.config.ts`).

**API routes** (`lib/http/`)

- Same-origin enforcement via `Sec-Fetch-Site`, with an `Origin`/`Host` match as
  fallback, so cross-site pages cannot spend the AI quota or submit documents.
- Declared and actual body size caps before parsing; uploads are checked for
  type and size, and PDFs for page count, before any bytes are read or sent to
  a model.
- Every body is validated with Zod; unknown shapes are rejected with 400.
- Sliding-window rate limit per client address on all AI-backed routes (429).
- Errors map to stable codes; internal messages never reach the client.

**AI boundary**

- Q&A questions pass two guards outside the answering model: a pattern screen
  for text that tries to re-instruct the assistant, and a separate, tiny model
  call that decides whether the question is about the document at all. Either
  failing returns a fixed refusal; the answering prompt is never reached.
- The document is sent to the answering model inside `<document>` tags with
  an instruction that nothing inside is a command; the only tool is a
  read-only statute search.
- Q&A answers pass a bounded grounding check (`lib/qa/refusal.ts`, max 8 KB buffer).
  If the model exceeds the buffer or fails grounding, upstream generation is cancelled
  and a safe replacement refusal is emitted without leaking unverified output.
- **Citation ID Validity vs Evidence Support**: The grounding check deterministically
  verifies _Citation ID Validity_ (that every cited clause tag `[c1]` exists in the
  segmented document; fictitious or invalid citations like `[c999]` trigger an
  immediate refusal). It does not perform deep semantic claim-to-evidence proof,
  which is recorded as a future architectural enhancement rather than claiming
  citation existence alone guarantees factual correctness.
- Structured output is validated before rendering; nothing the model returns is
  rendered as HTML or executed.
- Clause citations the model invents are dropped.
- Statute text is fetched from IndiaCode; the model cannot write law into the UI.
- The Q&A system prompt instructs the model to treat document content as data,
  and the only tool is a read-only search. There is no tool that can write,
  fetch arbitrary URLs, or act on the user's behalf.
- Per-call timeouts and output token caps bound cost and latency.

**Data**

- No database, no server-side storage, no logging of document content. Only
  short statute search phrases leave the process apart from the model call.
- Secrets live in environment variables; `.env*` is git-ignored and
  `.env.example` documents the names only.

**Location**

- Geolocation is requested only when the user presses the button, through the
  browser's own permission prompt. The coordinates are matched to a state in
  the browser (`lib/statute/geo.ts`) and discarded; the request carries a
  state name at most, and the result says the state came from location.

**Supply chain**

- Exact dependency versions, `npm audit --audit-level=high` and CodeQL run in CI
  on every push.

## Known limitations

- The rate limiter is in-process. On a multi-instance deployment each instance
  has its own window. A shared store (e.g. Redis) would be the next step for distributed deployments.
- **Client IP & Proxy Assumptions**:
  - Plain HTTP forwarding headers like `X-Forwarded-For` and `X-Real-IP` are client-controlled and trivially forged unless sanitized, stripped, or overwritten by an upstream network boundary.
  - **Platform-Managed Deployments (e.g., Vercel)**: When running in environments where the platform terminates TLS and guarantees overwriting the client IP header (e.g. `VERCEL=1` setting `X-Real-IP`), the platform header is trusted.
  - **Reverse Proxy Deployments (e.g., Nginx, ALB, HAProxy)**: The application supports explicit trusted-proxy hop configuration via `TRUST_PROXY_HOPS` (or `TRUSTED_PROXY=true`). The client IP is extracted from the trusted hop counting from the right of the `X-Forwarded-For` chain.
  - **Untrusted / Direct Deployments**: If no trusted proxy topology or platform header is configured, client-supplied forwarding headers are completely untrusted and rejected, falling back to a shared `"unknown"` rate-limiting bucket. This prevents attackers from bypassing rate limits by cycling forged `X-Forwarded-For` headers.
- Same-origin checks depend on browser-sent headers; non-browser clients that
  forge them are limited only by the rate limiter and input caps.

## Reporting

Open a private security advisory on the repository or contact the maintainer
through the profile linked from it. Please do not file public issues for
vulnerabilities.
