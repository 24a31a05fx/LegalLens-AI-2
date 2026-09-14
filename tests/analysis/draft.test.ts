import { describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { generateDraft } from "@/lib/analysis/draft";
import { MANDATORY_DRAFT_DISCLAIMER, type NegotiationDraftWire } from "@/lib/analysis/schemas";

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};

function mockModel(json: unknown): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: "text", text: JSON.stringify(json) }],
      finishReason: { unified: "stop", raw: "STOP" },
      usage,
      warnings: [],
    },
  });
}

const env = { GOOGLE_GENERATIVE_AI_API_KEY: "test-key" };

const sampleWireDraft: NegotiationDraftWire = {
  clauseId: "c3",
  riskTitle: "One-sided security deposit forfeiture",
  proposedChange:
    "Dear Landlord, with respect to Clause 3, I propose refund within 15 days subject to reasonable deductions with itemized bills.",
  explanation:
    "This establishes a reasonable timeframe and requires itemized accounting for any deductions.",
  clauseIds: ["c3", "c999"], // c999 is invalid/invented
  disclaimer: "Something else",
};

describe("generateDraft", () => {
  it("generates a verified negotiation draft and filters hallucinated citations", async () => {
    const draft = await generateDraft(
      {
        clauseId: "c3",
        clauseText: "Security deposit of Rs. 50,000 shall be forfeited upon termination.",
        riskTitle: "One-sided security deposit forfeiture",
        riskExplanation: "The landlord has unrestricted discretion to forfeit the entire deposit.",
        locale: "en",
        validClauseIds: ["c1", "c2", "c3"],
      },
      {
        factory: () => mockModel(sampleWireDraft),
        env,
      },
    );

    expect(draft.clauseId).toBe("c3");
    expect(draft.riskTitle).toBe("One-sided security deposit forfeiture");
    expect(draft.proposedChange).toContain("Dear Landlord");
    expect(draft.explanation).toContain("reasonable timeframe");
    expect(draft.clauseIds).toEqual(["c3"]); // c999 was filtered out
    expect(draft.disclaimer).toBe(MANDATORY_DRAFT_DISCLAIMER);
  });

  it("falls back to input.clauseId when all generated clauseIds are invalid", async () => {
    const wireWithBadIds: NegotiationDraftWire = {
      ...sampleWireDraft,
      clauseIds: ["c888", "c999"],
    };

    const draft = await generateDraft(
      {
        clauseId: "c3",
        clauseText: "Security deposit clause text",
        riskTitle: "Forfeiture risk",
        riskExplanation: "Risk explanation",
        locale: "hi",
        validClauseIds: ["c1", "c2", "c3"],
      },
      {
        factory: () => mockModel(wireWithBadIds),
        env,
      },
    );

    expect(draft.clauseIds).toEqual(["c3"]);
  });

  it("handles empty validClauseIds by defaulting validSet to [input.clauseId]", async () => {
    const draft = await generateDraft(
      {
        clauseId: "c5",
        clauseText: "Some text",
        riskTitle: "Notice risk",
        riskExplanation: "Explanation",
        locale: "en",
      },
      {
        factory: () => mockModel({ ...sampleWireDraft, clauseId: "c5", clauseIds: ["c5"] }),
        env,
      },
    );

    expect(draft.clauseIds).toEqual(["c5"]);
  });
});
