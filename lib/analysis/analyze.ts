import { generateText, Output } from "ai";
import { AI_DEADLINE_MS, AI_MAX_OUTPUT_TOKENS, LIMITS, type Locale } from "@/lib/constants";
import { withModelFallback, type ModelFactory } from "@/lib/ai/client";
import type { ModelEnv } from "@/lib/ai/models";
import { verifyCitations } from "@/lib/analysis/citations";
import { chunkDocument } from "@/lib/analysis/chunk";
import { detectCrossChunkInconsistencies } from "@/lib/analysis/cross-chunk";
import { mergeInconsistenciesList, mergeResults } from "@/lib/analysis/merge";
import { analysisSystemPrompt, analysisUserPrompt } from "@/lib/analysis/prompts";
import { documentBriefWireSchema, toBrief, type AnalysisResult } from "@/lib/analysis/schemas";
import { attachStatutes } from "@/lib/analysis/statutes";
import { centralActFor, domainHints } from "@/lib/statute/domain";
import type { ParsedDocument } from "@/lib/document/types";
import type { IndiaCodeClient } from "@/lib/statute/indiacode";
import type { IndianState } from "@/lib/statute/jurisdiction";

export interface AnalyzeInput {
  document: ParsedDocument;
  situation: string;
  locale: Locale;
  /** The user's state, used to prefer local legislation in statute lookups. */
  state: IndianState | null;
}

export interface AnalyzeDeps {
  factory: ModelFactory;
  env: ModelEnv;
  statutes: IndiaCodeClient;
  generate?: typeof generateText;
}

/**
 * Turn a parsed document into a verified brief.
 *
 * The model produces a schema-constrained JSON object; citations are then
 * checked against the real clause ids and statutes are fetched from IndiaCode.
 * Nothing the model wrote about the law is shown, only what the API returned.
 */
export async function analyzeDocument(
  input: AnalyzeInput,
  deps: AnalyzeDeps,
): Promise<AnalysisResult> {
  const generate = deps.generate ?? generateText;
  const { value, model } = await withModelFallback(deps.factory, deps.env, async (context) => {
    const { output } = await generate({
      model: context.model,
      output: Output.object({ schema: documentBriefWireSchema }),
      system: analysisSystemPrompt(input.locale),
      prompt: analysisUserPrompt(input),
      maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
      temperature: 0.2,
      abortSignal: context.abortSignal,
    });
    return toBrief(output);
  });

  const validIds = new Set(input.document.clauses.map((clause) => clause.id));
  const { brief, dropped } = verifyCitations(value, validIds);
  const risks = await attachStatutes(brief.risks, deps.statutes, {
    state: input.state,
    hints: domainHints(brief.documentType),
    centralAct: centralActFor(brief.documentType),
  });

  return {
    brief: { ...brief, risks },
    droppedCitations: dropped,
    model: `${model.provider}/${model.id}`,
  };
}

export interface ChunkOptions {
  chunkTargetChars?: number;
  maxDocumentChars?: number;
}

async function processChunks(
  chunks: ReturnType<typeof chunkDocument>,
  input: AnalyzeInput,
  deps: AnalyzeDeps,
): Promise<AnalysisResult[]> {
  const startTime = Date.now();
  const results: AnalysisResult[] = [];

  for (const chunk of chunks) {
    if (Date.now() - startTime >= AI_DEADLINE_MS) {
      break;
    }
    const result = await analyzeDocument({ ...input, document: chunk.document }, deps);
    results.push(result);
  }

  return results;
}

/**
 * Analyze a document with chunking for long documents.
 *
 * For documents within single-pass limits, calls analyzeDocument directly.
 * For longer documents, divides clauses into chunks without breaking clause
 * boundaries, analyzes each chunk within the shared deadline budget, merges
 * results deterministically, reconciles cross-chunk inconsistencies, and
 * verifies all citations globally against the complete document.
 */
export async function analyzeDocumentChunked(
  input: AnalyzeInput,
  deps: AnalyzeDeps,
  options?: ChunkOptions,
): Promise<AnalysisResult> {
  const maxDocChars = options?.maxDocumentChars ?? LIMITS.MAX_DOCUMENT_CHARS;
  const targetChars = options?.chunkTargetChars ?? LIMITS.CHUNK_TARGET_CHARS;

  if (input.document.charCount <= maxDocChars) {
    return analyzeDocument(input, deps);
  }

  const chunks = chunkDocument(input.document, targetChars);
  const firstChunk = chunks[0];
  if (chunks.length <= 1 || !firstChunk) {
    return analyzeDocument(input, deps);
  }

  const results = await processChunks(chunks, input, deps);
  if (results.length === 0) {
    return analyzeDocument({ ...input, document: firstChunk.document }, deps);
  }

  const merged = mergeResults(results);
  const crossInconsistencies = detectCrossChunkInconsistencies(results);
  if (crossInconsistencies.length > 0) {
    merged.brief.inconsistencies = mergeInconsistenciesList(
      merged.brief.inconsistencies,
      crossInconsistencies,
    );
  }

  const validIds = new Set(input.document.clauses.map((clause) => clause.id));
  const { brief: verifiedBrief, dropped } = verifyCitations(merged.brief, validIds);

  return {
    brief: { ...verifiedBrief, risks: merged.brief.risks },
    droppedCitations: merged.droppedCitations + dropped,
    model: merged.model,
  };
}
