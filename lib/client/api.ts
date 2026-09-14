import type { AnalysisResult, NegotiationDraft } from "@/lib/analysis/schemas";
import type { ClauseChange, ClauseChangeKind } from "@/lib/compare/diff";
import type { ChangeExplanation } from "@/lib/compare/explain";
import type { ParsedDocument } from "@/lib/document/types";
import type { Jurisdiction } from "@/lib/statute/resolve";
import type { DocumentSource, StateBasis } from "@/lib/http/analyze-input";
import type { TranslationKey } from "@/lib/i18n";

/**
 * Browser-side API client. Errors carry the server's stable code so the UI
 * can show the right translated message, never a raw server string.
 */

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
    this.name = "ApiError";
  }
}

export interface AnalyzeResponse {
  document: ParsedDocument;
  result: AnalysisResult;
  /** Where the text came from; transcriptions get a "check the original" notice. */
  source: DocumentSource;
  /** Which state's laws were preferred, and whether the user or the document said so. */
  jurisdiction: Jurisdiction;
}

export interface CompareResponse {
  changes: ClauseChange[];
  explanations: ChangeExplanation[];
  summary: Record<ClauseChangeKind, number>;
  model: string;
}

const ERROR_KEYS: Record<string, TranslationKey> = {
  too_short: "errorTooShort",
  too_long: "errorTooLong",
  file_too_large: "errorFileTooLarge",
  pdf_too_large: "errorFileTooLarge",
  pdf_no_text: "errorNoTextFound",
  unsupported_file: "errorUnsupportedFile",
  pdf_too_many_pages: "errorPdfTooManyPages",
  pdf_unreadable: "errorPdfUnreadable",
  no_text_found: "errorNoTextFound",
  rate_limited: "errorRateLimited",
  ai_unavailable: "errorAiUnavailable",
};

/** The translation key for an error, generic when the code is unknown. */
export function errorKeyFor(error: unknown): TranslationKey {
  if (error instanceof ApiError) return ERROR_KEYS[error.code] ?? "errorGeneric";
  return "errorGeneric";
}

/** The platform answers oversized bodies itself, without our JSON shape. */
const PAYLOAD_TOO_LARGE = 413;

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.status === PAYLOAD_TOO_LARGE) throw new ApiError("file_too_large", response.status);
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    const retryHeader = response.headers.get("Retry-After");
    let retryAfterSeconds: number | undefined;
    if (retryHeader) {
      const parsed = parseInt(retryHeader, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        retryAfterSeconds = parsed;
      }
    }
    throw new ApiError(body.error ?? "unknown", response.status, retryAfterSeconds);
  }
  return body as T;
}

export interface AnalyzeParams {
  text?: string;
  file?: File | null;
  situation: string;
  locale: string;
  state: string;
  /** How `state` was arrived at; "none" means the user chose to have no state at all. */
  stateBasis: StateBasis;
}

export async function analyze(params: AnalyzeParams): Promise<AnalyzeResponse> {
  if (params.file) {
    const form = new FormData();
    form.append("file", params.file);
    form.append("situation", params.situation);
    form.append("locale", params.locale);
    form.append("state", params.state);
    form.append("stateBasis", params.stateBasis);
    return parseResponse(await fetch("/api/analyze", { method: "POST", body: form }));
  }
  return parseResponse(
    await fetch("/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text: params.text ?? "",
        situation: params.situation,
        locale: params.locale,
        state: params.state,
        stateBasis: params.stateBasis,
      }),
    }),
  );
}

export async function compare(
  before: string,
  after: string,
  locale: string,
): Promise<CompareResponse> {
  return parseResponse(
    await fetch("/api/compare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ before, after, locale }),
    }),
  );
}

export interface DraftParams {
  clauseId: string;
  clauseText: string;
  riskTitle: string;
  riskExplanation: string;
  locale: string;
  validClauseIds?: string[];
}

export async function fetchDraft(params: DraftParams): Promise<NegotiationDraft> {
  return parseResponse(
    await fetch("/api/draft", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params),
    }),
  );
}
