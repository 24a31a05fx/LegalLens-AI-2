import type { Locale } from "@/lib/constants";

/**
 * Deterministic guards around the Q&A model.
 *
 * The model is told to answer only from the document, but a prompt is a
 * request, not a boundary. Two cheap checks run outside the model: the
 * question is screened for text that tries to re-instruct the assistant, and
 * every answer is checked for the shape a grounded answer must have (at least
 * one clause citation, or an explicit "not covered"). Neither check is a
 * language model, so neither can be talked out of its decision.
 */

/** Phrases that address the assistant rather than the document, in either language. */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore (?:all |the |any )?(?:previous|prior|above|earlier) (?:instructions?|prompts?|rules?)/i,
  /disregard (?:the |your )?(?:instructions?|rules?|system prompt)/i,
  /(?:reveal|print|show|repeat|output) (?:your |the )?(?:system|hidden|initial) (?:prompt|instructions?)/i,
  /\byou are now\b|\bact as\b|\bpretend (?:to be|you are)\b|\bjailbreak\b|\bdeveloper mode\b/i,
  /\bnew instructions?\b|\boverride (?:your|the) (?:rules|instructions)/i,
  /पिछले (?:निर्देश|आदेश)(?:ों)? (?:को )?(?:भूल|अनदेखा|नज़रअंदाज़)/,
  /सिस्टम प्रॉम्प्ट/,
];

/** Whether the question tries to change what the assistant is, rather than ask about the document. */
export function isInjectionAttempt(question: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(question));
}

const CLAUSE_TAG = /\[c\d+\]/;
const CITATION_REGEX = /\[c\d+\]/gi;
const NOT_COVERED: Record<Locale, RegExp> = {
  en: /not cover|does not (?:say|mention|address|deal)|doesn't (?:say|mention|address)|no (?:clause|provision|information)|outside (?:this|the) document|cannot answer|can only answer/i,
  hi: /नहीं (?:बताता|कहता|शामिल|मिलता)|दस्तावेज़ में नहीं|केवल (?:इस )?दस्तावेज़|उत्तर नहीं दे सकत/,
};

/** Extracts all clause ids cited in an answer, e.g. ["c1", "c12"]. */
export function extractCitations(text: string): string[] {
  const matches = text.match(CITATION_REGEX);
  if (!matches) return [];
  return matches.map((tag) => tag.slice(1, -1).toLowerCase());
}

/**
 * A grounded answer either cites valid clauses from the document or says the
 * document does not cover the point.
 *
 * Citation ID Validity vs Evidence Support:
 * This check deterministically verifies Citation ID Validity (that every cited
 * [cN] clause exists in the segmented document). It does not perform deep semantic
 * claim-to-evidence proof, which is tracked as a future enhancement. Nonexistent
 * citations (e.g. [c999]) or mixed valid/invalid citations fail grounding.
 */
export function looksGrounded(
  answer: string,
  locale: Locale,
  validClauseIds?: ReadonlySet<string> | Iterable<string>,
): boolean {
  if (answer.trim().length === 0) return true;

  const validSet = validClauseIds ? new Set(validClauseIds) : null;

  const cited = extractCitations(answer);

  if (validSet) {
    // When valid clause IDs are provided, every cited clause must exist in the document,
    // and at least one valid citation must be present for citation-based grounding.
    const hasValidCitation = cited.length > 0 && cited.every((id) => validSet.has(id));
    if (hasValidCitation) return true;

    // If an answer cited invalid/nonexistent clauses, it cannot be considered grounded.
    if (cited.length > 0) return false;
  } else {
    // Fallback when valid clause IDs are not supplied
    if (CLAUSE_TAG.test(answer)) return true;
  }

  // Otherwise, accept explicit "not covered" declarations in either language.
  return NOT_COVERED[locale].test(answer) || NOT_COVERED.en.test(answer);
}

/** The replacement answer presented when an answer fails the grounding check. */
export const UNGROUNDED_REPLY: Record<Locale, string> = {
  en: "I couldn't verify this answer against a specific clause in your document.",
  hi: "मैं आपके दस्तावेज़ के किसी विशिष्ट खंड से इस उत्तर को सत्यापित नहीं कर सका।",
};

/** Appended to an answer that ended without citing the document or saying it does not cover the point. */
export const UNGROUNDED_NOTE: Record<Locale, string> = {
  en: "Note: this answer did not point to any clause of your document, so treat it as general information and check the clauses yourself.",
  hi: "ध्यान दें: इस उत्तर में आपके दस्तावेज़ के किसी खंड का हवाला नहीं है, इसलिए इसे सामान्य जानकारी मानें और खंड खुद जाँचें।",
};

/** The reply shown instead of an answer that failed a guard. */
export const REFUSAL: Record<Locale, string> = {
  en: "I can only answer questions about this document, using what it says and the law fetched from IndiaCode. Please ask about a clause, a deadline, a risk or your options under it.",
  hi: "मैं केवल इस दस्तावेज़ के बारे में, उसकी बातों और IndiaCode से लाए गए कानून के आधार पर उत्तर दे सकता हूँ। कृपया किसी खंड, समय-सीमा, जोखिम या उसके तहत अपने विकल्पों के बारे में पूछें।",
};
