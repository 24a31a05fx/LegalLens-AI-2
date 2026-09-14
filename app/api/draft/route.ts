import { z } from "zod";
import { LIMITS } from "@/lib/constants";
import { generateDraft } from "@/lib/analysis/draft";
import { guardAiRequest, toHttpError } from "@/lib/http/ai-request";
import { jsonError, readJson } from "@/lib/http/guard";
import { toLocale } from "@/lib/i18n";
import { aiRateLimiter, serverDeps } from "@/lib/server/deps";

export const maxDuration = 120;

const draftRequestBodySchema = z.object({
  clauseId: z.string().trim().min(1).max(20),
  clauseText: z.string().trim().min(1).max(LIMITS.MAX_DOCUMENT_CHARS),
  riskTitle: z.string().trim().min(1).max(200),
  riskExplanation: z.string().trim().min(1).max(1000),
  locale: z.string().optional(),
  validClauseIds: z.array(z.string()).optional(),
});

const MAX_DRAFT_BODY_BYTES = LIMITS.MAX_DOCUMENT_CHARS * 4 + 8192;

/**
 * POST /api/draft
 *
 * Generates a polite, constructive negotiation counter-proposal or message
 * for a specific identified risk and clause. Citations are verified and
 * the mandatory legal disclaimer is attached.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    guardAiRequest(request, aiRateLimiter);
    const deps = serverDeps();
    const body = await readJson(request, draftRequestBodySchema, MAX_DRAFT_BODY_BYTES);
    const draft = await generateDraft(
      {
        clauseId: body.clauseId,
        clauseText: body.clauseText,
        riskTitle: body.riskTitle,
        riskExplanation: body.riskExplanation,
        locale: toLocale(body.locale),
        validClauseIds: body.validClauseIds,
      },
      deps,
    );
    return Response.json(draft);
  } catch (error) {
    return jsonError(toHttpError(error));
  }
}
