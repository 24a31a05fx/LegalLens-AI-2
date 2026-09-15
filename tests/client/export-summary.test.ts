import { describe, expect, it } from "vitest";
import { formatSummaryText } from "@/lib/client/export-summary";
import type { AnalysisResult } from "@/lib/analysis/schemas";
import { t } from "@/lib/i18n";

const BASE_RESULT: AnalysisResult = {
  model: "gemini-2.5-flash",
  droppedCitations: 0,
  brief: {
    documentType: "Rent agreement",
    parties: ["Landlord", "Tenant"],
    summary: [
      { text: "Eleven month lease.", clauseIds: ["c1", "c2"], confidence: "high" },
      { text: "No specific clause reference.", clauseIds: [], confidence: "low" },
    ],
    keyTerms: [{ term: "Lock-in", meaning: "Cannot leave early.", clauseId: "c3" }],
    obligations: [
      {
        party: "Tenant",
        action: "Pay rent",
        clauseId: "c2",
        deadline: { kind: "relative", days: 5, from: "month start" },
      },
      {
        party: "Landlord",
        action: "Refund deposit",
        clauseId: "c4",
        deadline: { kind: "absolute", date: "2026-12-31" },
      },
      {
        party: "Tenant",
        action: "Maintain property",
        clauseId: "c5",
        deadline: { kind: "unspecified" },
      },
      {
        party: "Tenant",
        action: "Malformed relative",
        clauseId: "c6",
        deadline: { kind: "relative" } as unknown as {
          kind: "relative";
          days: number;
          from: string;
        },
      },
      {
        party: "Landlord",
        action: "Malformed absolute",
        clauseId: "c7",
        deadline: { kind: "absolute" } as unknown as { kind: "absolute"; date: string },
      },
    ],
    risks: [
      {
        title: "High security deposit",
        severity: "high",
        clauseId: "c4",
        explanation: "Deposit is non-refundable.",
        statuteQuery: null,
        statute: {
          act: "Model Tenancy Act",
          title: "Section 10",
          snippet: "Security deposit shall not exceed two months rent.",
          url: "https://indiacode.nic.in",
        },
      },
      {
        title: "Unilateral termination",
        severity: "medium",
        clauseId: "c8",
        explanation: "Landlord can terminate anytime.",
        statuteQuery: null,
        statute: null,
      },
    ],
    inconsistencies: [],
    nextSteps: ["Review agreement."],
    questionsForLawyer: ["Is this lock-in valid?"],
    checklist: ["Identity proof", "Bank statements"],
  },
  complete: true,
  chunksProcessed: 1,
  chunksTotal: 1,
  chunksFailed: 0,
  analysisStatus: "complete",
};

describe("formatSummaryText", () => {
  it("formats a full brief with all sections in English", () => {
    const formatted = formatSummaryText(BASE_RESULT, (k, v) => t("en", k, v));
    expect(formatted).toContain("LEGAL DOCUMENT SUMMARY");
    expect(formatted).toContain("AI model: gemini-2.5-flash");
    expect(formatted).toContain("• Eleven month lease. [c1, c2]");
    expect(formatted).toContain("• No specific clause reference.");
    expect(formatted).toContain("• [HIGH] High security deposit [c4]");
    expect(formatted).toContain("Model Tenancy Act — Section 10");
    expect(formatted).toContain("• [MEDIUM] Unilateral termination [c8]");
    expect(formatted).toContain("• Tenant: Pay rent [c2] — 5 days from month start");
    expect(formatted).toContain("• Landlord: Refund deposit [c4] — 2026-12-31");
    expect(formatted).toContain("• Tenant: Maintain property [c5] — unspecified");
    expect(formatted).toContain("• Tenant: Malformed relative [c6] — unspecified");
    expect(formatted).toContain("• Landlord: Malformed absolute [c7] — unspecified");
    expect(formatted).toContain("☐ Identity proof");
    expect(formatted).toContain("☐ Bank statements");
    expect(formatted).toContain("• Is this lock-in valid?");
    expect(formatted).toContain("DISCLAIMER");
  });

  it("formats in Hindi with localized headings", () => {
    const formatted = formatSummaryText(BASE_RESULT, (k, v) => t("hi", k, v));
    expect(formatted).toContain("कानूनी दस्तावेज़ सारांश");
    expect(formatted).toContain("सारांश");
    expect(formatted).toContain("जोखिम");
    expect(formatted).toContain("समय-सीमाएँ");
    expect(formatted).toContain("कार्य सूची");
    expect(formatted).toContain("वकील से पूछें");
    expect(formatted).toContain("अस्वीकरण");
  });

  it("omits empty sections cleanly", () => {
    const emptyResult: AnalysisResult = {
      model: "test-model",
      droppedCitations: 0,
      brief: {
        documentType: "Notice",
        parties: ["Alice"],
        summary: [{ text: "Only summary.", clauseIds: [], confidence: "high" }],
        keyTerms: [],
        obligations: [],
        risks: [],
        inconsistencies: [],
        nextSteps: [],
        questionsForLawyer: [],
        checklist: [],
      },
      complete: true,
      chunksProcessed: 1,
      chunksTotal: 1,
      chunksFailed: 0,
      analysisStatus: "complete",
    };
    const formatted = formatSummaryText(emptyResult, (k, v) => t("en", k, v));
    expect(formatted).toContain("LEGAL DOCUMENT SUMMARY");
    expect(formatted).toContain("SUMMARY");
    expect(formatted).not.toContain("RISKS");
    expect(formatted).not.toContain("DEADLINES");
    expect(formatted).not.toContain("ACTION CHECKLIST");
    expect(formatted).not.toContain("QUESTIONS FOR A LAWYER");
    expect(formatted).toContain("DISCLAIMER");
  });
});
