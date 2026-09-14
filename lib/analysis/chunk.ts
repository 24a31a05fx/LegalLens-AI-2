import { LIMITS } from "@/lib/constants";
import type { Clause, ParsedDocument } from "@/lib/document/types";

export interface DocumentChunk {
  index: number;
  totalChunks: number;
  clauses: Clause[];
  document: ParsedDocument;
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

/**
 * Group document clauses into chunks without ever splitting individual clauses.
 *
 * Each chunk respects `targetChars` where possible. A single clause that is
 * longer than `targetChars` forms its own chunk rather than being split,
 * ensuring deterministic clause citations remain unbroken.
 */
export function chunkDocument(
  doc: ParsedDocument,
  targetChars: number = LIMITS.CHUNK_TARGET_CHARS,
): DocumentChunk[] {
  if (doc.clauses.length <= 1) {
    return [{ index: 0, totalChunks: 1, clauses: doc.clauses, document: doc }];
  }

  const clauseGroups: Clause[][] = [];
  let current: Clause[] = [];
  let currentChars = 0;

  for (const clause of doc.clauses) {
    const chars = clauseCharLength(clause);
    if (current.length > 0 && currentChars + chars > targetChars) {
      clauseGroups.push(current);
      current = [clause];
      currentChars = chars;
    } else {
      current.push(clause);
      currentChars += chars;
    }
  }

  clauseGroups.push(current);

  return clauseGroups.map((clauses, index) => ({
    index,
    totalChunks: clauseGroups.length,
    clauses,
    document: createChunkDoc(doc, clauses),
  }));
}
