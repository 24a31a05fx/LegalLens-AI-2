import type {
  AnalysisResult,
  DocumentBrief,
  KeyTerm,
  Obligation,
  RiskWithStatute,
  Severity,
  SummaryPoint,
} from "@/lib/analysis/schemas";

const SEVERITY_ORDER: Record<Severity, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

function mergeDocumentType(results: AnalysisResult[], fallback: string): string {
  for (const r of results) {
    const dt = r.brief.documentType.trim();
    if (dt && dt !== "Not a legal document") {
      return dt;
    }
  }
  return fallback.trim() || "Legal document";
}

function mergeParties(results: AnalysisResult[]): string[] {
  const seen = new Set<string>();
  const parties: string[] = [];
  for (const r of results) {
    for (const party of r.brief.parties) {
      const key = party.toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        parties.push(party.trim());
      }
    }
  }
  return parties.slice(0, 8);
}

function mergeSummary(results: AnalysisResult[]): SummaryPoint[] {
  const seenText = new Set<string>();
  const seenClauses = new Set<string>();
  const points: SummaryPoint[] = [];
  const allPoints = results.flatMap((r) => r.brief.summary);

  for (const pt of allPoints) {
    const textKey = pt.text.toLowerCase().trim();
    const isRedundant =
      seenText.has(textKey) ||
      (pt.clauseIds.length > 0 && pt.clauseIds.every((id) => seenClauses.has(id)));
    if (isRedundant) continue;

    seenText.add(textKey);
    pt.clauseIds.forEach((id) => seenClauses.add(id));
    points.push(pt);
  }

  return points.slice(0, 8);
}

function mergeKeyTerms(results: AnalysisResult[]): KeyTerm[] {
  const seen = new Set<string>();
  const terms: KeyTerm[] = [];
  for (const r of results) {
    for (const term of r.brief.keyTerms) {
      const key = term.term.toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        terms.push(term);
      }
    }
  }
  return terms.slice(0, 12);
}

function mergeObligations(results: AnalysisResult[]): Obligation[] {
  const seen = new Set<string>();
  const obligations: Obligation[] = [];
  for (const r of results) {
    for (const obl of r.brief.obligations) {
      const key = `${obl.clauseId}:${obl.party.toLowerCase().trim()}:${obl.action.toLowerCase().trim()}`;
      if (!seen.has(key)) {
        seen.add(key);
        obligations.push(obl);
      }
    }
  }
  return obligations.slice(0, 20);
}

function pickPreferredRisk(a: RiskWithStatute, b: RiskWithStatute): RiskWithStatute {
  if (a.statute && !b.statute) return a;
  if (!a.statute && b.statute) return b;
  return SEVERITY_ORDER[a.severity] >= SEVERITY_ORDER[b.severity] ? a : b;
}

function mergeRisks(results: AnalysisResult[]): RiskWithStatute[] {
  const riskMap = new Map<string, RiskWithStatute>();
  for (const r of results) {
    for (const risk of r.brief.risks) {
      const key = `${risk.clauseId}:${risk.title.toLowerCase().trim()}`;
      const existing = riskMap.get(key);
      if (!existing) {
        riskMap.set(key, risk);
      } else {
        riskMap.set(key, pickPreferredRisk(existing, risk));
      }
    }
  }
  return Array.from(riskMap.values()).slice(0, 12);
}

function mergeStringList(lists: string[][], limit: number): string[] {
  const seen = new Set<string>();
  const items: string[] = [];
  for (const list of lists) {
    for (const item of list) {
      const key = item.toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        items.push(item.trim());
      }
    }
  }
  return items.slice(0, limit);
}

export function mergeInconsistenciesList<T extends { description: string }>(
  listA: T[],
  listB: T[],
  limit = 8,
): T[] {
  const seen = new Set<string>();
  const items: T[] = [];
  for (const inc of [...listA, ...listB]) {
    const key = inc.description.toLowerCase().trim();
    if (!seen.has(key)) {
      seen.add(key);
      items.push(inc);
    }
  }
  return items.slice(0, limit);
}

/**
 * Deterministically merge multiple chunk analysis results into a single brief.
 *
 * Preserves clause ordering, deduplicates entities across boundaries,
 * maintains confidence markings and statutes, sums dropped citations,
 * and adheres to all documentBriefSchema array length bounds.
 */
export function mergeResults(results: AnalysisResult[]): AnalysisResult {
  const first = results[0];
  if (!first) {
    throw new Error("Cannot merge empty analysis results");
  }
  if (results.length === 1) {
    return first;
  }

  const droppedCitations = results.reduce((sum, r) => sum + r.droppedCitations, 0);
  const lookupsUsed = results.reduce((sum, r) => sum + (r.lookupsUsed ?? 0), 0);
  const inconsistencies = results.flatMap((r) => r.brief.inconsistencies);

  const brief: Omit<DocumentBrief, "risks"> & { risks: RiskWithStatute[] } = {
    documentType: mergeDocumentType(results, first.brief.documentType),
    parties: mergeParties(results),
    summary: mergeSummary(results),
    keyTerms: mergeKeyTerms(results),
    obligations: mergeObligations(results),
    risks: mergeRisks(results),
    inconsistencies: mergeInconsistenciesList(inconsistencies, []),
    nextSteps: mergeStringList(
      results.map((r) => r.brief.nextSteps),
      8,
    ),
    questionsForLawyer: mergeStringList(
      results.map((r) => r.brief.questionsForLawyer),
      8,
    ),
    checklist: mergeStringList(
      results.map((r) => r.brief.checklist),
      12,
    ),
  };

  const crossReferenceLimitation = results.some((r) => r.crossReferenceLimitation);
  const chunksProcessed = results.reduce((sum, r) => sum + r.chunksProcessed, 0);
  const chunksTotal = results.reduce((sum, r) => sum + r.chunksTotal, 0);
  const chunksFailed = results.reduce((sum, r) => sum + r.chunksFailed, 0);
  const complete = results.every((r) => r.complete) && chunksFailed === 0;
  const analysisStatus = complete ? "complete" : chunksProcessed > 0 ? "partial" : "failed";

  const isTranscribed = results.some((r) => r.isTranscribed);
  const hasUnreadableSections = results.some((r) => r.hasUnreadableSections);

  return {
    brief,
    droppedCitations,
    model: first.model,
    lookupsUsed,
    ...(crossReferenceLimitation ? { crossReferenceLimitation: true } : {}),
    complete,
    chunksProcessed,
    chunksTotal,
    chunksFailed,
    analysisStatus,
    ...(isTranscribed ? { isTranscribed: true } : {}),
    ...(hasUnreadableSections ? { hasUnreadableSections: true } : {}),
  };
}
