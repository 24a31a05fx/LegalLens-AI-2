import { describe, expect, it, vi } from "vitest";
import type { LanguageModel } from "ai";
import { analyzeDocument, analyzeDocumentChunked } from "@/lib/analysis/analyze";
import { AI_DEADLINE_MS, LIMITS } from "@/lib/constants";
import { analysisSystemPrompt, analysisUserPrompt } from "@/lib/analysis/prompts";
import type { DocumentBriefWire } from "@/lib/analysis/schemas";
import { segmentDocument } from "@/lib/document/segment";
import type { IndiaCodeClient } from "@/lib/statute/indiacode";

const document = segmentDocument(
  "RENT AGREEMENT\n\n1. Deposit\nThe tenant pays a deposit of three months rent.\n\n2. Notice\nThirty days notice by either side.",
);

const generated: DocumentBriefWire = {
  documentType: "Rent agreement",
  parties: ["Landlord", "Tenant"],
  summary: [{ text: "Deposit is three months of rent.", clauseIds: ["c1"], confidence: "high" }],
  keyTerms: [],
  obligations: [
    {
      party: "Either party",
      action: "Give notice",
      clauseId: "c2",
      deadline: { kind: "relative", days: 30, from: "the date notice is given", date: null },
    },
  ],
  risks: [
    {
      title: "Large deposit",
      severity: "medium",
      clauseId: "c1",
      explanation: "Three months is above what some state laws allow.",
      statuteQuery: "security deposit tenant limit",
    },
    { title: "Phantom", severity: "low", clauseId: "c9", explanation: "no", statuteQuery: null },
  ],
  inconsistencies: [],
  nextSteps: ["Ask for the deposit terms in writing."],
  questionsForLawyer: ["Is a three month deposit enforceable here?"],
  checklist: ["Signed copy", "Rent receipts"],
};

const statutes: IndiaCodeClient = {
  search: vi.fn(async () => [
    {
      ref: "karnataka-rent-act-1999/22",
      title: "Time limit for making deposit",
      act: "The Karnataka Rent Act, 1999",
      snippet: "…",
      url: "https://indiacode.ecourtsindia.com/karnataka-rent-act-1999/section/22/",
    },
  ]),
  getSection: vi.fn(),
};

describe("analyzeDocument", () => {
  it("generates a brief, verifies citations and attaches statutes", async () => {
    const generate = vi.fn(async () => ({ output: generated })) as never;
    const result = await analyzeDocument(
      { document, situation: "I am the tenant", locale: "en", state: "Karnataka" },
      {
        factory: () => ({ modelId: "m" }) as unknown as LanguageModel,
        env: { GOOGLE_GENERATIVE_AI_API_KEY: "g" },
        statutes,
        generate,
      },
    );
    expect(result.model).toBe("google/gemini-3.6-flash");
    expect(result.droppedCitations).toBe(1);
    expect(result.brief.risks).toHaveLength(1);
    expect(result.brief.risks[0]?.statute?.act).toBe("The Karnataka Rent Act, 1999");
    expect(result.brief.obligations[0]?.deadline).toEqual({
      kind: "relative",
      days: 30,
      from: "the date notice is given",
    });

    const call = (generate as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
      system: string;
      prompt: string;
      temperature: number;
    };
    expect(call.system).toBe(analysisSystemPrompt("en"));
    expect(call.prompt).toBe(analysisUserPrompt({ document, situation: "I am the tenant" }));
    expect(call.temperature).toBe(0.2);
  });
});

describe("analyzeDocumentChunked", () => {
  it("delegates to analyzeDocument when document charCount <= maxDocumentChars", async () => {
    const generate = vi.fn(async () => ({ output: generated })) as never;
    const result = await analyzeDocumentChunked(
      { document, situation: "I am the tenant", locale: "en", state: "Karnataka" },
      {
        factory: () => ({ modelId: "m" }) as unknown as LanguageModel,
        env: { GOOGLE_GENERATIVE_AI_API_KEY: "g" },
        statutes,
        generate,
      },
      { maxDocumentChars: 100_000 },
    );
    expect(result.brief.documentType).toBe("Rent agreement");
    expect(result.complete).toBe(true);
    expect(result.chunksProcessed).toBe(1);
    expect(result.chunksTotal).toBe(1);
    expect(result.chunksFailed).toBe(0);
    expect(result.analysisStatus).toBe("complete");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("chunks and merges long documents with cross-chunk reconciliation", async () => {
    const chunk1Output: DocumentBriefWire = {
      ...generated,
      summary: [{ text: "Summary chunk 1", clauseIds: ["c1"], confidence: "high" }],
      keyTerms: [{ term: "Lease Period", meaning: "11 months", clauseId: "c1" }],
      obligations: [
        {
          party: "Tenant",
          action: "Pay rent",
          clauseId: "c1",
          deadline: { kind: "relative", days: 5, from: "month start", date: null },
        },
      ],
    };
    const chunk2Output: DocumentBriefWire = {
      ...generated,
      summary: [{ text: "Summary chunk 2", clauseIds: ["c2"], confidence: "low" }],
      keyTerms: [{ term: "Lease Period", meaning: "36 months", clauseId: "c2" }],
      obligations: [
        {
          party: "Tenant",
          action: "Pay rent",
          clauseId: "c2",
          deadline: { kind: "relative", days: 10, from: "month start", date: null },
        },
      ],
    };

    let callCount = 0;
    const generate = vi.fn(async () => {
      callCount++;
      return { output: callCount === 1 ? chunk1Output : chunk2Output };
    }) as never;

    const result = await analyzeDocumentChunked(
      { document, situation: "", locale: "en", state: null },
      {
        factory: () => ({ modelId: "m" }) as unknown as LanguageModel,
        env: { GOOGLE_GENERATIVE_AI_API_KEY: "g" },
        statutes,
        generate,
      },
      { maxDocumentChars: 10, chunkTargetChars: 20 },
    );

    expect(generate).toHaveBeenCalledTimes(2);
    expect(result.complete).toBe(true);
    expect(result.chunksProcessed).toBe(2);
    expect(result.chunksTotal).toBe(2);
    expect(result.chunksFailed).toBe(0);
    expect(result.analysisStatus).toBe("complete");
    expect(result.brief.summary).toHaveLength(2);
    expect(result.brief.inconsistencies.length).toBeGreaterThan(0);
  });

  it("handles single chunk when chunkDocument returns 1 chunk despite exceeding maxDocumentChars", async () => {
    const singleClauseDoc = segmentDocument("Only one clause here that is long.");
    const generate = vi.fn(async () => ({ output: generated })) as never;
    const result = await analyzeDocumentChunked(
      { document: singleClauseDoc, situation: "", locale: "en", state: null },
      {
        factory: () => ({ modelId: "m" }) as unknown as LanguageModel,
        env: { GOOGLE_GENERATIVE_AI_API_KEY: "g" },
        statutes,
        generate,
      },
      { maxDocumentChars: 5, chunkTargetChars: 5 },
    );
    expect(result.brief.documentType).toBe("Rent agreement");
    expect(result.complete).toBe(true);
    expect(result.chunksProcessed).toBe(1);
    expect(result.chunksTotal).toBe(1);
    expect(result.chunksFailed).toBe(0);
    expect(result.analysisStatus).toBe("complete");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("breaks early when deadline is exceeded and falls back to chunk 0 if no results completed", async () => {
    const generate = vi.fn(async () => ({ output: generated })) as never;
    const nowSpy = vi.spyOn(Date, "now");
    // Start at 0, then during loop already exceed AI_DEADLINE_MS
    nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(1000 + AI_DEADLINE_MS + 5000);

    const result = await analyzeDocumentChunked(
      { document, situation: "", locale: "en", state: null },
      {
        factory: () => ({ modelId: "m" }) as unknown as LanguageModel,
        env: { GOOGLE_GENERATIVE_AI_API_KEY: "g" },
        statutes,
        generate,
      },
      { maxDocumentChars: 10, chunkTargetChars: 20 },
    );

    expect(result.brief.documentType).toBe("Rent agreement");
    expect(result.complete).toBe(false);
    expect(result.chunksProcessed).toBe(0);
    expect(result.chunksTotal).toBe(2);
    expect(result.chunksFailed).toBe(2);
    expect(result.analysisStatus).toBe("failed");
    nowSpy.mockRestore();
  });

  it("marks result as partial when one chunk fails", async () => {
    let callCount = 0;
    const generate = vi.fn(async () => {
      callCount++;
      if (callCount >= 2) {
        throw new Error("Model failed on chunk 2");
      }
      return { output: generated };
    }) as never;

    const result = await analyzeDocumentChunked(
      { document, situation: "", locale: "en", state: null },
      {
        factory: () => ({ modelId: "m" }) as unknown as LanguageModel,
        env: { GOOGLE_GENERATIVE_AI_API_KEY: "g" },
        statutes,
        generate,
      },
      { maxDocumentChars: 10, chunkTargetChars: 20 },
    );

    expect(result.complete).toBe(false);
    expect(result.chunksProcessed).toBe(1);
    expect(result.chunksTotal).toBe(2);
    expect(result.chunksFailed).toBe(1);
    expect(result.analysisStatus).toBe("partial");
  });

  it("marks result as partial when timeout occurs after first chunk completes", async () => {
    const generate = vi.fn(async () => ({ output: generated })) as never;
    const nowSpy = vi.spyOn(Date, "now");
    // Chunk 1 starts within budget, then chunk 2 sees timeout
    nowSpy
      .mockReturnValueOnce(1000) // start time
      .mockReturnValueOnce(2000) // before chunk 1
      .mockReturnValueOnce(1000 + AI_DEADLINE_MS + 5000); // before chunk 2

    const result = await analyzeDocumentChunked(
      { document, situation: "", locale: "en", state: null },
      {
        factory: () => ({ modelId: "m" }) as unknown as LanguageModel,
        env: { GOOGLE_GENERATIVE_AI_API_KEY: "g" },
        statutes,
        generate,
      },
      { maxDocumentChars: 10, chunkTargetChars: 20 },
    );

    expect(result.complete).toBe(false);
    expect(result.chunksProcessed).toBe(1);
    expect(result.chunksTotal).toBe(2);
    expect(result.chunksFailed).toBe(1);
    expect(result.analysisStatus).toBe("partial");
    nowSpy.mockRestore();
  });

  it("threads statute lookup budget across chunks and caps lookups at LIMITS.MAX_STATUTE_LOOKUPS", async () => {
    const doc3 = segmentDocument(
      "1. Clause One\nFirst clause text.\n\n2. Clause Two\nSecond clause text.\n\n3. Clause Three\nThird clause text.",
    );
    const mockStatutesSearch = vi.fn(async () => [
      {
        ref: "act/1",
        title: "Section Title",
        act: "Central Act, 2000",
        snippet: "...",
        url: "https://example.com",
      },
    ]);
    const mockStatutes: IndiaCodeClient = {
      search: mockStatutesSearch,
      getSection: vi.fn(),
    };

    const makeRisks = (prefix: string, clauseId: string) => [
      {
        title: `${prefix} Risk 1`,
        severity: "high" as const,
        clauseId,
        explanation: "Risk 1 explanation",
        statuteQuery: `${prefix} query 1`,
      },
      {
        title: `${prefix} Risk 2`,
        severity: "medium" as const,
        clauseId,
        explanation: "Risk 2 explanation",
        statuteQuery: `${prefix} query 2`,
      },
      {
        title: `${prefix} Risk 3`,
        severity: "low" as const,
        clauseId,
        explanation: "Risk 3 explanation",
        statuteQuery: `${prefix} query 3`,
      },
    ];

    let chunkIdx = 0;
    const generate = vi.fn(async () => {
      chunkIdx++;
      const cid = `c${chunkIdx}`;
      return {
        output: {
          ...generated,
          summary: [{ text: `Summary ${chunkIdx}`, clauseIds: [cid], confidence: "high" }],
          risks: makeRisks(`Chunk${chunkIdx}`, cid),
        },
      };
    }) as never;

    const result = await analyzeDocumentChunked(
      { document: doc3, situation: "", locale: "en", state: null },
      {
        factory: () => ({ modelId: "m" }) as unknown as LanguageModel,
        env: { GOOGLE_GENERATIVE_AI_API_KEY: "g" },
        statutes: mockStatutes,
        generate,
      },
      { maxDocumentChars: 10, chunkTargetChars: 20 },
    );

    expect(generate).toHaveBeenCalledTimes(3);
    expect(mockStatutesSearch).toHaveBeenCalledTimes(LIMITS.MAX_STATUTE_LOOKUPS);
    expect(result.lookupsUsed).toBe(LIMITS.MAX_STATUTE_LOOKUPS);

    const chunk3Risks = result.brief.risks.filter((r) => r.clauseId === "c3");
    expect(chunk3Risks.length).toBeGreaterThan(0);
    for (const r of chunk3Risks) {
      expect(r.statute).toBeNull();
    }

    const chunk1Risks = result.brief.risks.filter((r) => r.clauseId === "c1");
    expect(chunk1Risks.length).toBeGreaterThan(0);
    expect(chunk1Risks[0]?.statute).not.toBeNull();
  });

  it("attaches crossReferenceLimitation flag when definition clauses exceed chunk budget", async () => {
    const longDefDoc = segmentDocument(
      '1. Definitions\n"ExcessivelyLongTerm" means an excessively long definition that exceeds the character threshold budget.\n\n2. Clause Two\nSecond clause text.',
    );
    const generate = vi.fn(async () => ({ output: generated })) as never;
    const result = await analyzeDocumentChunked(
      { document: longDefDoc, situation: "", locale: "en", state: null },
      {
        factory: () => ({ modelId: "m" }) as unknown as LanguageModel,
        env: { GOOGLE_GENERATIVE_AI_API_KEY: "g" },
        statutes,
        generate,
      },
      { maxDocumentChars: 10, chunkTargetChars: 50 },
    );
    expect(result.crossReferenceLimitation).toBe(true);
  });
});

describe("prompts", () => {
  it("switches the output language and includes every clause tag", () => {
    expect(analysisSystemPrompt("hi")).toContain("Hindi");
    const prompt = analysisUserPrompt({ document, situation: "  " });
    expect(prompt).toContain("has not described their situation");
    expect(prompt).toContain("Document title: RENT AGREEMENT");
    expect(prompt).toContain("[c1] 1. Deposit");
    expect(prompt).toContain("[c2] 2. Notice");
  });

  it("omits the title line when the document has none", () => {
    const prompt = analysisUserPrompt({
      document: segmentDocument("Plain text only."),
      situation: "",
    });
    expect(prompt).not.toContain("Document title");
  });
});
