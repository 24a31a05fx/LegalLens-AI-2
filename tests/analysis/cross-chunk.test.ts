import { describe, expect, it } from "vitest";
import { detectCrossChunkInconsistencies } from "@/lib/analysis/cross-chunk";
import type { AnalysisResult } from "@/lib/analysis/schemas";

function fakeResult(briefOverrides: Partial<AnalysisResult["brief"]>): AnalysisResult {
  return {
    brief: {
      documentType: "Agreement",
      parties: [],
      summary: [{ text: "Summary", clauseIds: ["c1"], confidence: "high" }],
      keyTerms: [],
      obligations: [],
      risks: [],
      inconsistencies: [],
      nextSteps: [],
      questionsForLawyer: [],
      checklist: [],
      ...briefOverrides,
    },
    droppedCitations: 0,
    model: "test-model",
    complete: true,
    chunksProcessed: 1,
    chunksTotal: 1,
    chunksFailed: 0,
    analysisStatus: "complete",
  };
}

describe("detectCrossChunkInconsistencies", () => {
  it("returns empty array for single result or empty array", () => {
    expect(detectCrossChunkInconsistencies([])).toEqual([]);
    expect(detectCrossChunkInconsistencies([fakeResult({})])).toEqual([]);
  });

  it("detects conflicting definitions for the same term across chunks", () => {
    const r1 = fakeResult({
      keyTerms: [
        { term: "Lease Period", meaning: "11 months from commencement", clauseId: "c2" },
        { term: "Security Deposit", meaning: "INR 50,000", clauseId: "c3" },
      ],
    });
    const r2 = fakeResult({
      keyTerms: [
        { term: "lease period", meaning: "36 months with lock-in", clauseId: "c15" },
        { term: "Security Deposit", meaning: "INR 50,000", clauseId: "c3" }, // identical, no conflict
      ],
    });

    const inconsistencies = detectCrossChunkInconsistencies([r1, r2]);
    expect(inconsistencies).toHaveLength(1);
    expect(inconsistencies[0]?.description).toContain('Conflicting definitions for "lease period"');
    expect(inconsistencies[0]?.clauseIds).toEqual(["c2", "c15"]);
  });

  it("detects conflicting deadlines for obligations across chunks", () => {
    const r1 = fakeResult({
      obligations: [
        {
          party: "Tenant",
          action: "Vacate premises",
          clauseId: "c4",
          deadline: { kind: "relative", days: 15, from: "notice" },
        },
        {
          party: "Landlord",
          action: "Refund deposit",
          clauseId: "c5",
          deadline: { kind: "absolute", date: "2026-12-31" },
        },
      ],
    });
    const r2 = fakeResult({
      obligations: [
        {
          party: "tenant",
          action: "vacate premises",
          clauseId: "c18",
          deadline: { kind: "relative", days: 30, from: "notice" }, // relative days conflict
        },
        {
          party: "Landlord",
          action: "Refund deposit",
          clauseId: "c20",
          deadline: { kind: "absolute", date: "2026-10-30" }, // absolute dates conflict
        },
      ],
    });

    const inconsistencies = detectCrossChunkInconsistencies([r1, r2]);
    expect(inconsistencies).toHaveLength(2);
    expect(inconsistencies[0]?.description).toContain(
      'Conflicting deadlines for tenant on "vacate premises"',
    );
    expect(inconsistencies[0]?.clauseIds).toEqual(["c4", "c18"]);
    expect(inconsistencies[1]?.description).toContain(
      'Conflicting deadlines for Landlord on "Refund deposit"',
    );
    expect(inconsistencies[1]?.clauseIds).toEqual(["c5", "c20"]);
  });

  it("detects differing deadline kinds for the same party and action", () => {
    const r1 = fakeResult({
      obligations: [
        {
          party: "Vendor",
          action: "Deliver goods",
          clauseId: "c6",
          deadline: { kind: "relative", days: 10, from: "order" },
        },
      ],
    });
    const r2 = fakeResult({
      obligations: [
        {
          party: "Vendor",
          action: "Deliver goods",
          clauseId: "c12",
          deadline: { kind: "unspecified" },
        },
      ],
    });

    const inconsistencies = detectCrossChunkInconsistencies([r1, r2]);
    expect(inconsistencies).toHaveLength(1);
    expect(inconsistencies[0]?.clauseIds).toEqual(["c6", "c12"]);
  });

  it("does not flag matching deadlines or same clauseId obligations", () => {
    const r1 = fakeResult({
      keyTerms: [{ term: "Term A", meaning: "Meaning 1", clauseId: "c1" }],
      obligations: [
        {
          party: "Tenant",
          action: "Pay rent",
          clauseId: "c1",
          deadline: { kind: "relative", days: 5, from: "start" },
        },
        {
          party: "Tenant",
          action: "Vacate",
          clauseId: "c2",
          deadline: { kind: "absolute", date: "2026-09-01" },
        },
        {
          party: "Tenant",
          action: "Clean",
          clauseId: "c3",
          deadline: { kind: "unspecified" },
        },
      ],
    });
    const r2 = fakeResult({
      keyTerms: [{ term: "Term A", meaning: "Meaning 2", clauseId: "c1" }], // same clauseId
      obligations: [
        {
          party: "Tenant",
          action: "Pay rent",
          clauseId: "c1", // same clauseId
          deadline: { kind: "relative", days: 10, from: "start" },
        },
        {
          party: "Tenant",
          action: "Vacate",
          clauseId: "c4",
          deadline: { kind: "absolute", date: "2026-09-01" }, // identical date
        },
        {
          party: "Tenant",
          action: "Clean",
          clauseId: "c5",
          deadline: { kind: "unspecified" }, // both unspecified
        },
      ],
    });

    const inconsistencies = detectCrossChunkInconsistencies([r1, r2]);
    expect(inconsistencies).toHaveLength(0);
  });
});
