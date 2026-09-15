import { generateText, Output } from "ai";
import { AI_DEADLINE_MS, AI_MAX_OUTPUT_TOKENS, LIMITS, type Locale } from "@/lib/constants";
import { withModelFallback, type ModelFactory } from "@/lib/ai/client";
import type { ModelEnv } from "@/lib/ai/models";
import { verifyCitations } from "@/lib/analysis/citations";
import { chunkDocument } from "@/lib/analysis/chunk";
import { detectCrossChunkInconsistencies } from "@/lib/analysis/cross-chunk";
import { mergeInconsistenciesList, mergeResults } from "@/lib/analysis/merge";
import { analysisSystemPrompt, analysisUserPrompt } from "@/lib/analysis/prompts";
import {
  documentBriefWireSchema,
  toBrief,
  type AnalysisResult,
  type AnalysisStatus,
} from "@/lib/analysis/schemas";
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
  /** Maximum statute lookups to perform for this analysis. Defaults to LIMITS.MAX_STATUTE_LOOKUPS. */
  maxStatuteLookups?: number;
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
  const { risks, lookupsUsed } = await attachStatutes(brief.risks, deps.statutes, {
    state: input.state,
    hints: domainHints(brief.documentType),
    centralAct: centralActFor(brief.documentType),
    maxLookups: input.maxStatuteLookups,
  });

  return {
    brief: { ...brief, risks },
    droppedCitations: dropped,
    model: `${model.provider}/${model.id}`,
    lookupsUsed,
    complete: true,
    chunksProcessed: 1,
    chunksTotal: 1,
    chunksFailed: 0,
    analysisStatus: "complete",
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
  let remainingLookups = input.maxStatuteLookups ?? LIMITS.MAX_STATUTE_LOOKUPS;

  for (const chunk of chunks) {
    if (Date.now() - startTime >= AI_DEADLINE_MS) {
      break;
    }
    try {
      const result = await analyzeDocument(
        { ...input, document: chunk.document, maxStatuteLookups: remainingLookups },
        deps,
      );
      remainingLookups = Math.max(0, remainingLookups - (result.lookupsUsed as number));
      results.push(result);
    } catch (error) {
      console.warn("chunk analysis error", error);
      break;
    }
  }

  return results;
}

function resolveLimits(options?: ChunkOptions): { maxChars: number; targetChars: number } {
  return {
    maxChars: options?.maxDocumentChars ?? LIMITS.MAX_DOCUMENT_CHARS,
    targetChars: options?.chunkTargetChars ?? LIMITS.CHUNK_TARGET_CHARS,
  };
}

function reconcileMergedResults(results: AnalysisResult[]): AnalysisResult {
  const merged = mergeResults(results);
  const crossInconsistencies = detectCrossChunkInconsistencies(results);
  if (crossInconsistencies.length > 0) {
    merged.brief.inconsistencies = mergeInconsistenciesList(
      merged.brief.inconsistencies,
      crossInconsistencies,
    );
  }
  return merged;
}

interface ChunkCompletionMeta {
  complete: boolean;
  chunksProcessed: number;
  chunksTotal: number;
  chunksFailed: number;
  analysisStatus: AnalysisStatus;
}

function getProvenanceMeta(merged: AnalysisResult) {
  return {
    isTranscribed: merged.isTranscribed,
    extractionSource: merged.extractionSource,
    hasUnreadableSections: merged.hasUnreadableSections,
  };
}

function finalizeMergedResult(
  merged: AnalysisResult,
  fullDocument: ParsedDocument,
  hasLimitation: boolean,
  completion: ChunkCompletionMeta,
): AnalysisResult {
  const validIds = new Set(fullDocument.clauses.map((clause) => clause.id));
  const { brief: verifiedBrief, dropped } = verifyCitations(merged.brief, validIds);
  const provenanceMeta = getProvenanceMeta(merged);

  return {
    brief: { ...verifiedBrief, risks: merged.brief.risks },
    droppedCitations: merged.droppedCitations + dropped,
    model: merged.model,
    lookupsUsed: merged.lookupsUsed,
    ...(hasLimitation ? { crossReferenceLimitation: true } : {}),
    ...completion,
    ...provenanceMeta,
  };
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
  const { maxChars, targetChars } = resolveLimits(options);
  if (input.document.charCount <= maxChars) {
    return analyzeDocument(input, deps);
  }

  const chunks = chunkDocument(input.document, targetChars);
  const firstChunk = chunks[0];
  if (!firstChunk || chunks.length <= 1) {
    return analyzeDocument(input, deps);
  }

  const results = await processChunks(chunks, input, deps);
  const chunksTotal = chunks.length;
  const chunksProcessed = results.length;
  const chunksFailed = chunksTotal - chunksProcessed;
  const complete = chunksProcessed === chunksTotal;
  const analysisStatus: AnalysisStatus =
    chunksProcessed === chunksTotal ? "complete" : chunksProcessed > 0 ? "partial" : "failed";

  if (results.length === 0) {
    // Fallback does NOT increment chunksProcessed; record as failed
    const fallback = await analyzeDocument({ ...input, document: firstChunk.document }, deps);
    return finalizeMergedResult(fallback, input.document, true, {
      complete: false,
      chunksProcessed: 0,
      chunksTotal,
      chunksFailed: chunksTotal,
      analysisStatus: "failed",
    });
  }

  const merged = reconcileMergedResults(results);
  const hasLimitation =
    chunks.some((c) => c.crossReferenceLimitation) || Boolean(merged.crossReferenceLimitation);

  return finalizeMergedResult(merged, input.document, hasLimitation, {
    complete,
    chunksProcessed,
    chunksTotal,
    chunksFailed,
    analysisStatus,
  });
}
