import { generateText, Output } from "ai";
import { withModelFallback, type ModelFactory } from "@/lib/ai/client";
import type { ModelEnv } from "@/lib/ai/models";
import type { Locale } from "@/lib/constants";
import { negotiationDraftSystemPrompt, negotiationDraftUserPrompt } from "@/lib/analysis/prompts";
import {
  MANDATORY_DRAFT_DISCLAIMER,
  negotiationDraftWireSchema,
  toDraft,
  type NegotiationDraft,
} from "@/lib/analysis/schemas";

export interface GenerateDraftInput {
  clauseId: string;
  clauseText: string;
  riskTitle: string;
  riskExplanation: string;
  locale: Locale;
  validClauseIds?: string[];
}

export interface DraftDeps {
  factory: ModelFactory;
  env: ModelEnv;
  generate?: typeof generateText;
}

/**
 * Generate a polite, constructive negotiation counter-proposal.
 *
 * Grounded in the identified risk and specific clause. Output is validated
 * against schemas, clause citations are checked against known clause ids,
 * and the mandatory legal disclaimer is strictly preserved.
 */
export async function generateDraft(
  input: GenerateDraftInput,
  deps: DraftDeps,
): Promise<NegotiationDraft> {
  const generate = deps.generate ?? generateText;
  const { value } = await withModelFallback(deps.factory, deps.env, async (context) => {
    const { output } = await generate({
      model: context.model,
      output: Output.object({ schema: negotiationDraftWireSchema }),
      system: negotiationDraftSystemPrompt(input.locale),
      prompt: negotiationDraftUserPrompt(input),
      maxOutputTokens: 1024,
      temperature: 0.2,
      abortSignal: context.abortSignal,
    });
    return toDraft(output);
  });

  const validSet = input.validClauseIds ? new Set(input.validClauseIds) : new Set([input.clauseId]);
  const safeClauseIds = value.clauseIds.filter((id) => validSet.has(id));
  return {
    ...value,
    clauseIds: safeClauseIds.length > 0 ? safeClauseIds : [input.clauseId],
    disclaimer: MANDATORY_DRAFT_DISCLAIMER,
  };
}
