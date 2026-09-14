import { LIMITS } from "@/lib/constants";
import type { Clause, ParsedDocument } from "@/lib/document/types";

export interface DocumentChunk {
  index: number;
  totalChunks: number;
  clauses: Clause[];
  document: ParsedDocument;
  crossReferenceLimitation?: boolean;
}

export const DEFINITION_BUDGET_RATIO = 0.2;

const DEFINITION_HEADING_PATTERN = /\b(definitions?|interpretations?)\b/i;
const DEFINITION_TEXT_PATTERN =
  /(?:["“'][A-Z][^"”']+["”']|\b[A-Z][A-Za-z0-9\s"']{1,40})\s+(?:means|shall mean|refers to)\b/i;

/**
 * Deterministically detect whether a clause plausibly contains defined terms.
 * Matches standard headings or defined-term assignment phrases.
 */
export function isDefinitionClause(clause: Clause): boolean {
  if (clause.heading && DEFINITION_HEADING_PATTERN.test(clause.heading)) {
    return true;
  }
  return DEFINITION_TEXT_PATTERN.test(clause.text);
}

function clauseCharLength(clause: Clause): number {
  return clause.text.length + (clause.heading ? clause.heading.length + 1 : 0);
}

function createChunkDoc(doc: ParsedDocument, clauses: Clause[]): ParsedDocument {
  const charCount = clauses.reduce((sum, c) => sum + clauseCharLength(c), 0);
  const wordCount = clauses.reduce(
    (sum, c) => sum + (c.text.trim().length === 0 ? 0 : c.text.trim().split(/\s+/).length),
    0,
  );
  return {
    title: doc.title,
    clauses,
    charCount,
    wordCount,
  };
}

function formatContextDefinition(clause: Clause): Clause {
  const prefix = "Referenced definitions (for context only)";
  return {
    ...clause,
    heading: clause.heading ? `${prefix}: ${clause.heading}` : prefix,
  };
}

function partitionClauses(clauses: Clause[], targetChars: number): Clause[][] {
  const groups: Clause[][] = [];
  let current: Clause[] = [];
  let currentChars = 0;

  for (const clause of clauses) {
    const chars = clauseCharLength(clause);
    if (current.length > 0 && currentChars + chars > targetChars) {
      groups.push(current);
      current = [clause];
      currentChars = chars;
    } else {
      current.push(clause);
      currentChars += chars;
    }
  }
  groups.push(current);
  return groups;
}

/**
 * Group document clauses into chunks without ever splitting individual clauses.
 *
 * Each chunk respects `targetChars` where possible. A single clause that is
 * longer than `targetChars` forms its own chunk rather than being split,
 * ensuring deterministic clause citations remain unbroken.
 *
 * For cross-chunk definitions:
 * - Option A: prepends detected definition clauses not already present in the chunk
 *   with a synthetic heading for model context.
 * - Option B fallback: if total definition characters exceed the definition budget,
 *   skips injection and sets crossReferenceLimitation: true.
 */
export function chunkDocument(
  doc: ParsedDocument,
  targetChars: number = LIMITS.CHUNK_TARGET_CHARS,
): DocumentChunk[] {
  if (doc.clauses.length <= 1) {
    return [{ index: 0, totalChunks: 1, clauses: doc.clauses, document: doc }];
  }

  const clauseGroups = partitionClauses(doc.clauses, targetChars);
  if (clauseGroups.length <= 1) {
    return [{ index: 0, totalChunks: 1, clauses: doc.clauses, document: doc }];
  }

  const defClauses = doc.clauses.filter(isDefinitionClause);
  const totalDefChars = defClauses.reduce((sum, c) => sum + clauseCharLength(c), 0);
  const exceedsBudget = totalDefChars > targetChars * DEFINITION_BUDGET_RATIO;

  return clauseGroups.map((clauses, index) => {
    if (exceedsBudget) {
      return {
        index,
        totalChunks: clauseGroups.length,
        clauses,
        document: createChunkDoc(doc, clauses),
        crossReferenceLimitation: true,
      };
    }

    const ownIds = new Set(clauses.map((c) => c.id));
    const foreignDefs = defClauses.filter((d) => !ownIds.has(d.id)).map(formatContextDefinition);

    return {
      index,
      totalChunks: clauseGroups.length,
      clauses,
      document: createChunkDoc(doc, [...foreignDefs, ...clauses]),
    };
  });
}
