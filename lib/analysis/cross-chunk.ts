import type { AnalysisResult, Inconsistency, KeyTerm, Obligation } from "@/lib/analysis/schemas";

function detectConflictingTerms(results: AnalysisResult[]): Inconsistency[] {
  const termMap = new Map<string, KeyTerm>();
  const inconsistencies: Inconsistency[] = [];

  for (const r of results) {
    for (const term of r.brief.keyTerms) {
      const key = term.term.toLowerCase().trim();
      const existing = termMap.get(key);
      if (!existing) {
        termMap.set(key, term);
      } else if (
        existing.clauseId !== term.clauseId &&
        existing.meaning.toLowerCase().trim() !== term.meaning.toLowerCase().trim()
      ) {
        inconsistencies.push({
          description: `Conflicting definitions for "${term.term}" in ${existing.clauseId} and ${term.clauseId}`,
          clauseIds: [existing.clauseId, term.clauseId],
        });
      }
    }
  }

  return inconsistencies;
}

function deadlinesDiffer(a: Obligation["deadline"], b: Obligation["deadline"]): boolean {
  if (a.kind !== b.kind) return true;
  if (a.kind === "relative" && b.kind === "relative") {
    return a.days !== b.days;
  }
  if (a.kind === "absolute" && b.kind === "absolute") {
    return a.date !== b.date;
  }
  return false;
}

function detectConflictingObligations(results: AnalysisResult[]): Inconsistency[] {
  const oblMap = new Map<string, Obligation>();
  const inconsistencies: Inconsistency[] = [];

  for (const r of results) {
    for (const obl of r.brief.obligations) {
      const key = `${obl.party.toLowerCase().trim()}:${obl.action.toLowerCase().trim()}`;
      const existing = oblMap.get(key);
      if (!existing) {
        oblMap.set(key, obl);
      } else if (
        existing.clauseId !== obl.clauseId &&
        deadlinesDiffer(existing.deadline, obl.deadline)
      ) {
        inconsistencies.push({
          description: `Conflicting deadlines for ${obl.party} on "${obl.action}" in ${existing.clauseId} and ${obl.clauseId}`,
          clauseIds: [existing.clauseId, obl.clauseId],
        });
      }
    }
  }

  return inconsistencies;
}

/**
 * Deterministic cross-chunk reconciliation pass.
 *
 * Scans metadata across chunks to identify conflicting definitions
 * or contradictory deadlines for the same party and action.
 */
export function detectCrossChunkInconsistencies(results: AnalysisResult[]): Inconsistency[] {
  if (results.length <= 1) {
    return [];
  }

  const termConflicts = detectConflictingTerms(results);
  const oblConflicts = detectConflictingObligations(results);

  return [...termConflicts, ...oblConflicts].slice(0, 8);
}
