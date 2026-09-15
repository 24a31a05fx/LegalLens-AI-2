import { describe, expect, it } from "vitest";
import { mergeInconsistenciesList, mergeResults } from "@/lib/analysis/merge";
import type { AnalysisResult } from "@/lib/analysis/schemas";

const DEFAULT_RESULT: AnalysisResult = {
  brief: {
    documentType: "Lease Agreement",
    parties: ["Landlord", "Tenant"],
    summary: [{ text: "Initial deposit required.", clauseIds: ["c1"], confidence: "high" }],
    keyTerms: [{ term: "Premises", meaning: "The property at Flat 101", clauseId: "c1" }],
    obligations: [
      {
        party: "Tenant",
        action: "Pay rent",
        clauseId: "c1",
        deadline: { kind: "relative", days: 5, from: "start of month" },
      },
    ],
    risks: [
      {
        title: "Late fee penalty",
        severity: "medium",
        clauseId: "c1",
        explanation: "Late fee applies after 5 days",
        statuteQuery: "rent late fee limit",
        statute: null,
      },
    ],
    inconsistencies: [{ description: "Rent amount varies in preamble", clauseIds: ["c1"] }],
    nextSteps: ["Sign contract"],
    questionsForLawyer: ["Is late fee valid?"],
    checklist: ["PAN card copy"],
  },
  droppedCitations: 0,
  model: "google/gemini-3.6-flash",
  complete: true,
  chunksProcessed: 1,
  chunksTotal: 1,
  chunksFailed: 0,
  analysisStatus: "complete",
};

function applyOverrides(base: AnalysisResult, overrides: Record<string, unknown>): AnalysisResult {
  const {
    dropped,
    model,
    complete,
    chunksProcessed,
    chunksTotal,
    chunksFailed,
    analysisStatus,
    isTranscribed,
    hasUnreadableSections,
    ...brief
  } = overrides;
  Object.assign(base.brief, brief);
  if (dropped !== undefined) base.droppedCitations = Number(dropped);
  if (model !== undefined) base.model = String(model);
  if (complete !== undefined) base.complete = Boolean(complete);
  if (chunksProcessed !== undefined) base.chunksProcessed = Number(chunksProcessed);
  if (chunksTotal !== undefined) base.chunksTotal = Number(chunksTotal);
  if (chunksFailed !== undefined) base.chunksFailed = Number(chunksFailed);
  if (analysisStatus !== undefined) {
    base.analysisStatus = analysisStatus as AnalysisResult["analysisStatus"];
  }
  if (isTranscribed !== undefined) base.isTranscribed = Boolean(isTranscribed);
  if (hasUnreadableSections !== undefined) {
    base.hasUnreadableSections = Boolean(hasUnreadableSections);
  }
  return base;
}

function fakeResult(
  overrides?: Partial<AnalysisResult["brief"]> & {
    dropped?: number;
    model?: string;
    complete?: boolean;
    chunksProcessed?: number;
    chunksTotal?: number;
    chunksFailed?: number;
    analysisStatus?: AnalysisResult["analysisStatus"];
    isTranscribed?: boolean;
    hasUnreadableSections?: boolean;
  },
): AnalysisResult {
  const base: AnalysisResult = {
    ...DEFAULT_RESULT,
    brief: { ...DEFAULT_RESULT.brief },
  };
  if (!overrides) return base;
  return applyOverrides(base, overrides);
}

describe("mergeResults", () => {
  it("throws when given an empty results array", () => {
    expect(() => mergeResults([])).toThrow("Cannot merge empty analysis results");
  });

  it("returns single result directly when only one result is passed", () => {
    const res = fakeResult();
    expect(mergeResults([res])).toBe(res);
  });

  it("merges documentType preferring actual legal types over 'Not a legal document'", () => {
    const r1 = fakeResult({ documentType: "Not a legal document" });
    const r2 = fakeResult({ documentType: "Employment Contract" });
    const merged = mergeResults([r1, r2]);
    expect(merged.brief.documentType).toBe("Employment Contract");

    const r3 = fakeResult({ documentType: "Not a legal document" });
    const r4 = fakeResult({ documentType: "" });
    expect(mergeResults([r3, r4]).brief.documentType).toBe("Not a legal document");

    const r5 = fakeResult({ documentType: "" });
    const r6 = fakeResult({ documentType: "" });
    expect(mergeResults([r5, r6]).brief.documentType).toBe("Legal document");
  });

  it("merges parties deduplicating case-insensitively and caps at 8", () => {
    const r1 = fakeResult({ parties: ["Landlord", "tenant", "Guarantor"] });
    const r2 = fakeResult({
      parties: [
        "TENANT",
        "landlord",
        "Witness 1",
        "Witness 2",
        "Witness 3",
        "Witness 4",
        "Witness 5",
        "Witness 6",
        "Witness 7",
      ],
    });
    const merged = mergeResults([r1, r2]);
    expect(merged.brief.parties).toEqual([
      "Landlord",
      "tenant",
      "Guarantor",
      "Witness 1",
      "Witness 2",
      "Witness 3",
      "Witness 4",
      "Witness 5",
    ]);
  });

  it("merges summary points deduplicating identical text and preserves confidence", () => {
    const r1 = fakeResult({
      summary: [
        { text: "Point A", clauseIds: ["c1"], confidence: "high" },
        { text: "Point B", clauseIds: ["c2"], confidence: "low" },
      ],
    });
    const r2 = fakeResult({
      summary: [
        { text: "point a", clauseIds: ["c1"], confidence: "high" }, // duplicate case-insensitive
        { text: "Point C", clauseIds: ["c3"], confidence: "high" },
      ],
    });
    const merged = mergeResults([r1, r2]);
    expect(merged.brief.summary).toHaveLength(3);
    expect(merged.brief.summary.map((s) => s.text)).toEqual(["Point A", "Point B", "Point C"]);
  });

  it("merges key terms deduplicating by term and caps at 12", () => {
    const r1 = fakeResult({
      keyTerms: [
        { term: "Premises", meaning: "Apartment", clauseId: "c1" },
        { term: "Deposit", meaning: "Three months", clauseId: "c2" },
      ],
    });
    const r2 = fakeResult({
      keyTerms: [
        { term: "premises", meaning: "Duplicated term", clauseId: "c3" },
        { term: "Notice Period", meaning: "30 days", clauseId: "c4" },
      ],
    });
    const merged = mergeResults([r1, r2]);
    expect(merged.brief.keyTerms).toHaveLength(3);
    expect(merged.brief.keyTerms.map((k) => k.term)).toEqual([
      "Premises",
      "Deposit",
      "Notice Period",
    ]);
  });

  it("merges obligations deduplicating by clauseId, party and action", () => {
    const r1 = fakeResult({
      obligations: [
        {
          party: "Tenant",
          action: "Pay rent",
          clauseId: "c1",
          deadline: { kind: "relative", days: 5, from: "month start" },
        },
      ],
    });
    const r2 = fakeResult({
      obligations: [
        {
          party: "tenant",
          action: "pay rent",
          clauseId: "c1",
          deadline: { kind: "relative", days: 5, from: "month start" },
        },
        {
          party: "Landlord",
          action: "Provide receipts",
          clauseId: "c2",
          deadline: { kind: "unspecified" },
        },
      ],
    });
    const merged = mergeResults([r1, r2]);
    expect(merged.brief.obligations).toHaveLength(2);
    expect(merged.brief.obligations.map((o) => o.party)).toEqual(["Tenant", "Landlord"]);
  });

  it("merges risks deduplicating by clauseId and title, preferring statute and higher severity", () => {
    const r1 = fakeResult({
      risks: [
        {
          title: "Deposit risk",
          severity: "low",
          clauseId: "c1",
          explanation: "Low risk without statute",
          statuteQuery: "deposit",
          statute: null,
        },
        {
          title: "Arbitration clause",
          severity: "medium",
          clauseId: "c5",
          explanation: "Arbitration seated elsewhere",
          statuteQuery: null,
          statute: null,
        },
      ],
    });
    const r2 = fakeResult({
      risks: [
        {
          title: "Deposit risk",
          severity: "medium",
          clauseId: "c1",
          explanation: "Deposit risk with verified statute",
          statuteQuery: "deposit",
          statute: {
            act: "Rent Control Act",
            title: "Security deposit cap",
            snippet: "Deposit shall not exceed one month",
            url: "https://example.com/act",
          },
        },
        {
          title: "Arbitration clause",
          severity: "high",
          clauseId: "c5",
          explanation: "High severity arbitration issue",
          statuteQuery: null,
          statute: null,
        },
      ],
    });
    const merged = mergeResults([r1, r2]);
    expect(merged.brief.risks).toHaveLength(2);
    // Deposit risk should have picked the one with the statute
    expect(merged.brief.risks[0]?.statute?.act).toBe("Rent Control Act");
    // Arbitration clause should have picked the higher severity 'high'
    expect(merged.brief.risks[1]?.severity).toBe("high");

    // Also verify when r1 already has the statute and r2 has null, or equal severity
    const r3 = fakeResult({
      risks: [
        {
          title: "Deposit risk",
          severity: "high",
          clauseId: "c1",
          explanation: "First has statute",
          statuteQuery: null,
          statute: { act: "Act 1", title: "T1", snippet: "S1", url: "U1" },
        },
        {
          title: "Equal severity risk",
          severity: "medium",
          clauseId: "c2",
          explanation: "First",
          statuteQuery: null,
          statute: null,
        },
      ],
    });
    const r4 = fakeResult({
      risks: [
        {
          title: "Deposit risk",
          severity: "low",
          clauseId: "c1",
          explanation: "Second has no statute",
          statuteQuery: null,
          statute: null,
        },
        {
          title: "Equal severity risk",
          severity: "medium",
          clauseId: "c2",
          explanation: "Second",
          statuteQuery: null,
          statute: null,
        },
      ],
    });
    const merged2 = mergeResults([r3, r4]);
    expect(merged2.brief.risks[0]?.statute?.act).toBe("Act 1");
    expect(merged2.brief.risks[1]?.explanation).toBe("First");
  });

  it("sums dropped citations and preserves first model", () => {
    const r1 = fakeResult({ dropped: 2, model: "google/gemini-3.6-flash" });
    const r2 = fakeResult({ dropped: 3, model: "google/gemini-2.5-pro" });
    const merged = mergeResults([r1, r2]);
    expect(merged.droppedCitations).toBe(5);
    expect(merged.model).toBe("google/gemini-3.6-flash");
  });

  it("merges string lists (nextSteps, questions, checklist) deduplicating and capping", () => {
    const r1 = fakeResult({
      nextSteps: ["Step 1", "Step 2"],
      questionsForLawyer: ["Q1"],
      checklist: ["Item 1", "Item 2"],
    });
    const r2 = fakeResult({
      nextSteps: ["step 1", "Step 3"],
      questionsForLawyer: ["q1", "Q2"],
      checklist: ["item 1", "Item 3"],
    });
    const merged = mergeResults([r1, r2]);
    expect(merged.brief.nextSteps).toEqual(["Step 1", "Step 2", "Step 3"]);
    expect(merged.brief.questionsForLawyer).toEqual(["Q1", "Q2"]);
    expect(merged.brief.checklist).toEqual(["Item 1", "Item 2", "Item 3"]);
  });

  it("mergeInconsistenciesList deduplicates descriptions and respects limit", () => {
    const listA = [{ description: "Inconsistency 1" }, { description: "Inconsistency 2" }];
    const listB = [{ description: "inconsistency 1" }, { description: "Inconsistency 3" }];
    const merged = mergeInconsistenciesList(listA, listB, 2);
    expect(merged).toHaveLength(2);
    expect(merged.map((i) => i.description)).toEqual(["Inconsistency 1", "Inconsistency 2"]);
  });

  it("ensures a definition clause injected into multiple chunks appears exactly once in the merged summary", () => {
    const r1 = fakeResult({
      summary: [
        { text: "Definitions are established in clause 1.", clauseIds: ["c1"], confidence: "high" },
      ],
    });
    const r2 = fakeResult({
      summary: [
        { text: "Referenced definitions context.", clauseIds: ["c1"], confidence: "high" },
        { text: "Operational obligations in clause 2.", clauseIds: ["c2"], confidence: "high" },
      ],
    });
    const r3 = fakeResult({
      summary: [
        { text: "Definitions context re-injected.", clauseIds: ["c1"], confidence: "high" },
        { text: "Termination provisions in clause 3.", clauseIds: ["c3"], confidence: "high" },
      ],
    });

    const merged = mergeResults([r1, r2, r3]);
    const c1Entries = merged.brief.summary.filter((s) => s.clauseIds.includes("c1"));
    expect(c1Entries).toHaveLength(1);
    expect(c1Entries[0]?.text).toBe("Definitions are established in clause 1.");
    expect(merged.brief.summary).toHaveLength(3);
  });

  it("propagates crossReferenceLimitation when present in any chunk result", () => {
    const r1 = fakeResult();
    const r2 = { ...fakeResult(), crossReferenceLimitation: true };
    const merged = mergeResults([r1, r2]);
    expect(merged.crossReferenceLimitation).toBe(true);
  });

  it("merges completion metadata when all chunks succeed", () => {
    const r1 = fakeResult({
      complete: true,
      chunksProcessed: 1,
      chunksTotal: 1,
      chunksFailed: 0,
      analysisStatus: "complete",
    });
    const r2 = fakeResult({
      complete: true,
      chunksProcessed: 1,
      chunksTotal: 1,
      chunksFailed: 0,
      analysisStatus: "complete",
    });
    const merged = mergeResults([r1, r2]);
    expect(merged.complete).toBe(true);
    expect(merged.chunksProcessed).toBe(2);
    expect(merged.chunksTotal).toBe(2);
    expect(merged.chunksFailed).toBe(0);
    expect(merged.analysisStatus).toBe("complete");
  });

  it("merges completion metadata when some chunks fail", () => {
    const r1 = fakeResult({
      complete: true,
      chunksProcessed: 1,
      chunksTotal: 1,
      chunksFailed: 0,
      analysisStatus: "complete",
    });
    const r2 = fakeResult({
      complete: false,
      chunksProcessed: 0,
      chunksTotal: 1,
      chunksFailed: 1,
      analysisStatus: "failed",
    });
    const merged = mergeResults([r1, r2]);
    expect(merged.complete).toBe(false);
    expect(merged.chunksProcessed).toBe(1);
    expect(merged.chunksTotal).toBe(2);
    expect(merged.chunksFailed).toBe(1);
    expect(merged.analysisStatus).toBe("partial");
  });

  it("merges completion metadata when zero chunks succeed", () => {
    const r1 = fakeResult({
      complete: false,
      chunksProcessed: 0,
      chunksTotal: 1,
      chunksFailed: 1,
      analysisStatus: "failed",
    });
    const r2 = fakeResult({
      complete: false,
      chunksProcessed: 0,
      chunksTotal: 1,
      chunksFailed: 1,
      analysisStatus: "failed",
    });
    const merged = mergeResults([r1, r2]);
    expect(merged.complete).toBe(false);
    expect(merged.chunksProcessed).toBe(0);
    expect(merged.chunksTotal).toBe(2);
    expect(merged.chunksFailed).toBe(2);
    expect(merged.analysisStatus).toBe("failed");
  });

  it("propagates transcription and unreadable provenance flags when present", () => {
    const r1 = fakeResult({ isTranscribed: true, hasUnreadableSections: false });
    const r2 = fakeResult({ isTranscribed: false, hasUnreadableSections: true });
    const merged = mergeResults([r1, r2]);
    expect(merged.isTranscribed).toBe(true);
    expect(merged.hasUnreadableSections).toBe(true);
  });
});
