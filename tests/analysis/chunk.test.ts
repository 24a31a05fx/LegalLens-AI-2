import { describe, expect, it } from "vitest";
import { chunkDocument, isDefinitionClause } from "@/lib/analysis/chunk";
import { renderForModel } from "@/lib/document/segment";
import type { ParsedDocument } from "@/lib/document/types";

function createDoc(
  clauses: Array<{ id: string; text: string; heading?: string | null }>,
): ParsedDocument {
  const parsedClauses = clauses.map((c, i) => ({
    id: c.id,
    index: i,
    heading: c.heading ?? null,
    text: c.text,
  }));
  const charCount = parsedClauses.reduce(
    (sum, c) => sum + c.text.length + (c.heading ? c.heading.length + 1 : 0),
    0,
  );
  const wordCount = parsedClauses.reduce(
    (sum, c) => sum + c.text.split(/\s+/).filter(Boolean).length,
    0,
  );
  return {
    title: "Test Document",
    clauses: parsedClauses,
    charCount,
    wordCount,
  };
}

describe("chunkDocument", () => {
  it("returns a single chunk for empty documents or single-clause documents", () => {
    const emptyDoc = createDoc([]);
    const emptyChunks = chunkDocument(emptyDoc);
    expect(emptyChunks).toHaveLength(1);
    expect(emptyChunks[0]?.clauses).toHaveLength(0);

    const singleDoc = createDoc([{ id: "c1", text: "Clause 1 text." }]);
    const singleChunks = chunkDocument(singleDoc);
    expect(singleChunks).toHaveLength(1);
    expect(singleChunks[0]?.clauses).toHaveLength(1);
    expect(singleChunks[0]?.document.title).toBe("Test Document");
  });

  it("keeps all clauses in a single chunk if total size is within targetChars", () => {
    const doc = createDoc([
      { id: "c1", text: "Short clause 1" },
      { id: "c2", text: "Short clause 2" },
      { id: "c3", text: "Short clause 3" },
    ]);
    const chunks = chunkDocument(doc, 1000);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.clauses).toHaveLength(3);
    expect(chunks[0]?.totalChunks).toBe(1);
  });

  it("splits clauses across multiple chunks without ever splitting individual clauses", () => {
    const doc = createDoc([
      { id: "c1", heading: "Heading 1", text: "A".repeat(40) },
      { id: "c2", heading: null, text: "B".repeat(40) },
      { id: "c3", heading: "Heading 3", text: "C".repeat(40) },
      { id: "c4", heading: null, text: "D".repeat(40) },
    ]);

    // targetChars = 60 ensures c1 (50 chars) fits in chunk 1, adding c2 (40 chars) exceeds 60,
    // so c2 goes to chunk 2, c3 goes to chunk 3, c4 goes to chunk 4.
    const chunks = chunkDocument(doc, 60);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.every((c) => c.totalChunks === chunks.length)).toBe(true);

    const allClauses = chunks.flatMap((c) => c.clauses);
    expect(allClauses).toHaveLength(4);
    expect(allClauses.map((c) => c.id)).toEqual(["c1", "c2", "c3", "c4"]);
  });

  it("handles an individual clause that alone exceeds targetChars without splitting it", () => {
    const doc = createDoc([
      { id: "c1", text: "Small clause" },
      { id: "c2", text: "G".repeat(500) },
      { id: "c3", text: "Small clause again" },
    ]);

    const chunks = chunkDocument(doc, 100);
    expect(chunks).toHaveLength(3);
    const chunkIds = chunks.map((c) => c.clauses.map((cl) => cl.id));
    expect(chunkIds).toEqual([["c1"], ["c2"], ["c3"]]);
    const secondChunk = chunks[1];
    expect(secondChunk?.clauses[0]?.text).toHaveLength(500);
    expect(chunks[0]?.document.wordCount).toBeGreaterThan(0);
    expect(chunks[0]?.document.charCount).toBeGreaterThan(0);
  });

  it("computes wordCount 0 for whitespace-only clauses", () => {
    const doc = createDoc([
      { id: "c1", text: "   " },
      { id: "c2", text: "Hello world" },
    ]);
    const chunks = chunkDocument(doc, 10);
    expect(chunks[0]?.document.wordCount).toBe(0);
    expect(chunks[1]?.document.wordCount).toBe(2);
  });

  it("prepends definition clause from chunk 1 into chunk 3 rendered context", () => {
    const doc = createDoc([
      {
        id: "c1",
        heading: null,
        text: '"Term" means X.',
      },
      {
        id: "c1b",
        heading: "Interpretation",
        text: '"Other" means Y.',
      },
      {
        id: "c2",
        heading: "2. Middle clause",
        text: "M".repeat(290),
      },
      {
        id: "c3",
        heading: "3. Later clause",
        text: "Refers to Term in practice.",
      },
    ]);

    const chunks = chunkDocument(doc, 300);
    expect(chunks).toHaveLength(3);

    const chunk3 = chunks[2];
    expect(chunk3).toBeDefined();
    if (!chunk3) throw new Error("Missing chunk 3");

    const renderedContext = renderForModel(chunk3.document);
    expect(renderedContext).toContain('"Term" means X.');
    expect(renderedContext).toContain("Referenced definitions (for context only)\n");
    expect(renderedContext).toContain("Referenced definitions (for context only): Interpretation");
    expect(renderedContext).toContain("Refers to Term in practice.");
    expect(chunk3.clauses.map((c) => c.id)).toEqual(["c3"]);
    expect(chunk3.crossReferenceLimitation).toBeUndefined();
  });

  it("sets crossReferenceLimitation flag when injecting definitions exceeds budget (Option B fallback)", () => {
    const doc = createDoc([
      {
        id: "c1",
        heading: "Definitions",
        text: '"LengthyDefinedTerm" means an excessively long definition that easily exceeds budget.',
      },
      {
        id: "c2",
        heading: "Operation",
        text: "Operational rules and performance commitments.",
      },
    ]);

    const chunks = chunkDocument(doc, 100);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.crossReferenceLimitation).toBe(true);
    expect(chunks[1]?.crossReferenceLimitation).toBe(true);

    const chunk2 = chunks[1];
    if (!chunk2) throw new Error("Missing chunk 2");
    const renderedChunk2 = renderForModel(chunk2.document);
    expect(renderedChunk2).not.toContain("Referenced definitions (for context only)");
    expect(chunk2.document.clauses.map((c) => c.id)).toEqual(["c2"]);
  });

  it("detects definition clauses using isDefinitionClause", () => {
    expect(
      isDefinitionClause({ id: "c1", index: 0, heading: "Definitions", text: "Some text" }),
    ).toBe(true);
    expect(
      isDefinitionClause({ id: "c2", index: 1, heading: "Interpretation", text: "Some text" }),
    ).toBe(true);
    expect(
      isDefinitionClause({
        id: "c3",
        index: 2,
        heading: null,
        text: '"Premises" shall mean the flat 101.',
      }),
    ).toBe(true);
    expect(
      isDefinitionClause({
        id: "c4",
        index: 3,
        heading: null,
        text: "Deposit refers to security funds.",
      }),
    ).toBe(true);
    expect(
      isDefinitionClause({
        id: "c5",
        index: 4,
        heading: "General",
        text: "The tenant must keep premises clean.",
      }),
    ).toBe(false);
  });
});
