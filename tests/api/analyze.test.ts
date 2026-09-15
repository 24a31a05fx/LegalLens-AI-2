import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/analyze/route";
import { resolveJurisdiction } from "@/lib/statute/resolve";
import type { DocumentBriefWire } from "@/lib/analysis/schemas";
import { LIMITS } from "@/lib/constants";
import { aiRateLimiter, analysisCache, setServerDeps } from "@/lib/server/deps";
import { buildSimplePdf } from "@/tests/fixtures/pdf";
import { SAMPLE_TEXT, fakeDeps, jsonPost } from "@/tests/api/helpers";

const brief: DocumentBriefWire = {
  documentType: "Rent agreement",
  parties: ["Landlord", "Tenant"],
  summary: [{ text: "Deposit is three months rent.", clauseIds: ["c1"], confidence: "high" }],
  keyTerms: [],
  obligations: [],
  risks: [],
  inconsistencies: [],
  nextSteps: [],
  questionsForLawyer: [],
  checklist: [],
};

afterEach(() => {
  setServerDeps(null);
  aiRateLimiter.reset();
  analysisCache.clear();
});

/** A same-origin multipart upload of `bytes` under `name` with the given declared type. */
function multipart(bytes: Uint8Array, name: string, type: string): Request {
  const form = new FormData();
  form.append("file", new File([bytes as unknown as BlobPart], name, { type }));
  return new Request("https://app.example/api/analyze", {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin" },
    body: form,
  });
}

describe("POST /api/analyze", () => {
  it("analyses pasted text and returns the document with its brief", async () => {
    const generate = vi.fn<(...args: unknown[]) => Promise<{ output: DocumentBriefWire }>>(() =>
      Promise.resolve({ output: brief }),
    );
    setServerDeps(fakeDeps(generate));
    const response = await POST(
      jsonPost("/api/analyze", {
        text: SAMPLE_TEXT,
        situation: "tenant",
        locale: "hi",
        state: "Karnataka",
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.document.clauses).toHaveLength(2);
    expect(body.result.brief.documentType).toBe("Rent agreement");
    expect(body.result.model).toBe("google/gemini-3.6-flash");
    const call = generate.mock.calls[0]?.[0] as unknown as { system: string; prompt: string };
    expect(call.system).toContain("Hindi");
    expect(call.prompt).toContain("tenant");
  });

  it("serves repeated requests from cache without re-running analysis", async () => {
    const generate = vi.fn<(...args: unknown[]) => Promise<{ output: DocumentBriefWire }>>(() =>
      Promise.resolve({ output: brief }),
    );
    setServerDeps(fakeDeps(generate));
    const payload = {
      text: SAMPLE_TEXT,
      situation: "tenant",
      locale: "en" as const,
      state: "Karnataka",
    };
    const res1 = await POST(jsonPost("/api/analyze", payload));
    expect(res1.status).toBe(200);

    const res2 = await POST(jsonPost("/api/analyze", payload));
    expect(res2.status).toBe(200);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("analyses an uploaded PDF", async () => {
    setServerDeps(fakeDeps(vi.fn(async () => ({ output: brief }))));
    const form = new FormData();
    const pdf = buildSimplePdf([SAMPLE_TEXT.split("\n").filter(Boolean)]);
    form.append(
      "file",
      new File([pdf as unknown as BlobPart], "agreement.pdf", { type: "application/pdf" }),
    );
    form.append("situation", new File([new Uint8Array(2)], "not-a-string.bin"));
    form.append("locale", "en");
    form.append("state", "Nowhere");
    const response = await POST(
      new Request("https://app.example/api/analyze", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
        body: form,
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.document.clauses.length).toBeGreaterThan(0);
    expect(body.source).toBe("pdf");
  });

  it("prefers the user's state, then the document's, then none", async () => {
    expect(resolveJurisdiction("Kerala", "Flat in Bengaluru 560001")).toEqual({
      state: "Kerala",
      basis: "user",
    });
    expect(resolveJurisdiction(null, "Flat in Bengaluru 560001")).toEqual({
      state: "Karnataka",
      basis: "document",
    });
    expect(resolveJurisdiction(null, "No place named.")).toEqual({ state: null, basis: "none" });
    expect(resolveJurisdiction("Goa", "x", "location")).toEqual({
      state: "Goa",
      basis: "location",
    });
  });

  it("reports a state that came from the browser's location as such", async () => {
    setServerDeps(fakeDeps(vi.fn(async () => ({ output: brief }))));
    const response = await POST(
      jsonPost("/api/analyze", { text: SAMPLE_TEXT, state: "Goa", stateBasis: "location" }),
    );
    await expect(response.json()).resolves.toMatchObject({
      jurisdiction: { state: "Goa", basis: "location" },
    });
  });

  it("uses the document's own city for statute lookups when no state is sent", async () => {
    const generate = vi.fn(async () => ({ output: brief }));
    setServerDeps(fakeDeps(generate));
    const response = await POST(
      jsonPost("/api/analyze", { text: `${SAMPLE_TEXT}\n\nThe flat is at Sample Road, Pune.` }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      jurisdiction: { state: "Maharashtra", basis: "document" },
    });
  });

  it("transcribes a PDF with no text layer and says so", async () => {
    const generate = vi.fn(async (call: { messages?: unknown }) =>
      call.messages ? { text: SAMPLE_TEXT } : { output: brief },
    );
    setServerDeps(fakeDeps(generate));
    const scan = buildSimplePdf([["hi"]]);
    const response = await POST(multipart(scan, "scan.pdf", "application/pdf"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.source).toBe("transcription");
    expect(body.document.clauses).toHaveLength(2);
    expect(generate).toHaveBeenCalledTimes(2);
    const sent = generate.mock.calls[0]?.[0] as {
      messages: Array<{ content: Array<{ type: string; data?: Uint8Array }> }>;
    };
    const filePart = sent.messages[0]?.content.find((part) => part.type === "file");
    expect(filePart?.data?.byteLength).toBe(scan.byteLength);
  });

  it("transcribes a photo and refuses one with nothing readable", async () => {
    const generate = vi.fn(async (call: { messages?: unknown }) =>
      call.messages ? { text: SAMPLE_TEXT } : { output: brief },
    );
    setServerDeps(fakeDeps(generate));
    const ok = await POST(multipart(new Uint8Array([0xff, 0xd8, 0xff]), "photo.jpg", ""));
    expect(ok.status).toBe(200);
    await expect(ok.json()).resolves.toMatchObject({ source: "transcription" });

    setServerDeps(fakeDeps(vi.fn(async () => ({ text: "..." }))));
    const blank = await POST(
      multipart(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]), "blank.png", "image/png"),
    );
    expect(blank.status).toBe(400);
    await expect(blank.json()).resolves.toMatchObject({ error: "no_text_found" });
  });

  it("refuses a file whose bytes are not what its name and type claim", async () => {
    setServerDeps(fakeDeps(vi.fn()));
    const response = await POST(multipart(new Uint8Array(8), "photo.jpg", "image/jpeg"));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "unsupported_file" });
  });

  it("rejects file types it cannot read", async () => {
    setServerDeps(fakeDeps(vi.fn()));
    const response = await POST(multipart(new Uint8Array(4), "notes.docx", ""));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "unsupported_file" });
  });

  it("treats a body without a content type as JSON", async () => {
    setServerDeps(fakeDeps(vi.fn(() => Promise.resolve({ output: brief }))));
    const response = await POST(
      new Request("https://app.example/api/analyze", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
        body: new Blob([JSON.stringify({ text: SAMPLE_TEXT })]),
      }),
    );
    expect(response.status).toBe(200);
  });

  it("rejects a multipart request without a file", async () => {
    setServerDeps(fakeDeps(vi.fn()));
    const form = new FormData();
    form.append("situation", "x");
    const response = await POST(
      new Request("https://app.example/api/analyze", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
        body: form,
      }),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "missing_file" });
  });

  it("maps PDF problems to stable error codes", async () => {
    setServerDeps(fakeDeps(vi.fn()));
    const form = new FormData();
    form.append("file", new File([new TextEncoder().encode("%PDF-1.4 but not really")], "x.pdf"));
    const response = await POST(
      new Request("https://app.example/api/analyze", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
        body: form,
      }),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "pdf_unreadable" });
  });

  it("rejects an oversized file by declared size", async () => {
    setServerDeps(fakeDeps(vi.fn()));
    const form = new FormData();
    form.append("file", new File([new Uint8Array(LIMITS.MAX_UPLOAD_BYTES + 1)], "big.pdf"));
    const response = await POST(
      new Request("https://app.example/api/analyze", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
        body: form,
      }),
    );
    await expect(response.json()).resolves.toMatchObject({ error: "file_too_large" });
  });

  it("rejects text that is too short or too long", async () => {
    setServerDeps(fakeDeps(vi.fn()));
    const short = await POST(jsonPost("/api/analyze", { text: "hi" }));
    await expect(short.json()).resolves.toMatchObject({ error: "too_short" });
    const long = await POST(
      jsonPost("/api/analyze", { text: "x".repeat(LIMITS.MAX_CHUNKED_DOCUMENT_CHARS + 1) }),
    );
    await expect(long.json()).resolves.toMatchObject({ error: "too_long" });
  });

  it("analyzes a document exceeding MAX_DOCUMENT_CHARS using chunking", async () => {
    const generate = vi.fn<(...args: unknown[]) => Promise<{ output: DocumentBriefWire }>>(() =>
      Promise.resolve({ output: brief }),
    );
    setServerDeps(fakeDeps(generate));
    const longDoc = `1. First Clause\n${"A".repeat(35_000)}\n\n2. Second Clause\n${"B".repeat(35_000)}`;
    const response = await POST(
      jsonPost("/api/analyze", {
        text: longDoc,
        situation: "",
        locale: "en",
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.document.charCount).toBeGreaterThan(LIMITS.MAX_DOCUMENT_CHARS);
    expect(body.result.brief.documentType).toBe("Rent agreement");
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("serves a repeated document from the cache without a second model call", async () => {
    const generate = vi.fn(async () => ({ output: brief }));
    setServerDeps(fakeDeps(generate));
    const body = { text: SAMPLE_TEXT, situation: "tenant", locale: "en", state: "Karnataka" };
    const first = await POST(jsonPost("/api/analyze", body));
    const second = await POST(jsonPost("/api/analyze", body));
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(generate).toHaveBeenCalledTimes(1);
    await POST(jsonPost("/api/analyze", { ...body, situation: "landlord" }));
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("refuses cross-site callers", async () => {
    setServerDeps(fakeDeps(vi.fn()));
    const response = await POST(
      jsonPost("/api/analyze", { text: SAMPLE_TEXT }, { "sec-fetch-site": "cross-site" }),
    );
    expect(response.status).toBe(403);
  });

  it("returns 503 when every model fails", async () => {
    setServerDeps(fakeDeps(vi.fn(async () => Promise.reject(new Error("quota")))));
    const response = await POST(jsonPost("/api/analyze", { text: SAMPLE_TEXT }));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: "ai_unavailable" });
  });

  it("builds real dependencies once when none are injected", async () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "g");
    const { serverDeps } = await import("@/lib/server/deps");
    const first = serverDeps();
    expect(serverDeps()).toBe(first);
    expect(first.env.GOOGLE_GENERATIVE_AI_API_KEY).toBe("g");
    vi.unstubAllEnvs();
  });

  it("propagates extraction provenance and unreadable section flags for text, pdf, and transcribed uploads", async () => {
    // 1. Text JSON
    setServerDeps(fakeDeps(vi.fn(async () => ({ output: brief }))));
    const textRes = await POST(jsonPost("/api/analyze", { text: SAMPLE_TEXT }));
    expect(textRes.status).toBe(200);
    const textBody = await textRes.json();
    expect(textBody.isTranscribed).toBe(false);
    expect(textBody.extractionSource).toBe("text");
    expect(textBody.hasUnreadableSections).toBe(false);
    expect(textBody.result.isTranscribed).toBe(false);
    expect(textBody.result.extractionSource).toBe("text");
    expect(textBody.result.hasUnreadableSections).toBe(false);

    // 2. Transcribed scan with no unreadable marker
    const cleanGenerate = vi.fn(async (call: { messages?: unknown }) =>
      call.messages ? { text: SAMPLE_TEXT } : { output: brief },
    );
    setServerDeps(fakeDeps(cleanGenerate));
    const cleanScanRes = await POST(
      multipart(new Uint8Array([0xff, 0xd8, 0xff]), "scan.jpg", "image/jpeg"),
    );
    expect(cleanScanRes.status).toBe(200);
    const cleanScanBody = await cleanScanRes.json();
    expect(cleanScanBody.isTranscribed).toBe(true);
    expect(cleanScanBody.extractionSource).toBe("transcription");
    expect(cleanScanBody.hasUnreadableSections).toBe(false);
    expect(cleanScanBody.result.isTranscribed).toBe(true);
    expect(cleanScanBody.result.hasUnreadableSections).toBe(false);

    // 3. Transcribed scan with [unreadable] marker
    const unreadableGenerate = vi.fn(async (call: { messages?: unknown }) =>
      call.messages
        ? {
            text: `RENT AGREEMENT\n\n1. Deposit\nThe tenant pays a deposit of three months rent [unreadable] within thirty days.\n\n2. Notice\nEither party may end this agreement with thirty days written notice.`,
          }
        : { output: brief },
    );
    setServerDeps(fakeDeps(unreadableGenerate));
    const unreadableScanRes = await POST(
      multipart(new Uint8Array([0xff, 0xd8, 0xff]), "unreadable.jpg", "image/jpeg"),
    );
    expect(unreadableScanRes.status).toBe(200);
    const unreadableScanBody = await unreadableScanRes.json();
    expect(unreadableScanBody.isTranscribed).toBe(true);
    expect(unreadableScanBody.extractionSource).toBe("transcription");
    expect(unreadableScanBody.hasUnreadableSections).toBe(true);
    expect(unreadableScanBody.result.isTranscribed).toBe(true);
    expect(unreadableScanBody.result.hasUnreadableSections).toBe(true);
  });
});
