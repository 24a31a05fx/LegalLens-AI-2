/**
 * Deterministic plain-text formatter for the analysis result.
 *
 * Every section is locale-aware through the supplied `t` function. The model
 * never touches this output; the formatter is a pure function of the brief.
 */

import type { AnalysisResult, RiskWithStatute, Obligation } from "@/lib/analysis/schemas";
import type { TranslationKey } from "@/lib/i18n";

type T = (key: TranslationKey, vars?: Record<string, string | number>) => string;

function pushSectionHeader(lines: string[], title: string): void {
  lines.push(title);
  lines.push("-".repeat(title.length));
}

function appendSummary(lines: string[], summary: AnalysisResult["brief"]["summary"], t: T): void {
  pushSectionHeader(lines, t("exportSummarySection"));
  for (const point of summary) {
    const refs = point.clauseIds.length > 0 ? ` [${point.clauseIds.join(", ")}]` : "";
    lines.push(`• ${point.text}${refs}`);
  }
  lines.push("");
}

function appendRisks(lines: string[], risks: RiskWithStatute[], t: T): void {
  if (risks.length === 0) return;
  pushSectionHeader(lines, t("exportRisksSection"));
  for (const risk of risks) {
    const severity = risk.severity.toUpperCase();
    lines.push(`• [${severity}] ${risk.title} [${risk.clauseId}]`);
    lines.push(`  ${risk.explanation}`);
    if (risk.statute) {
      lines.push(`  ${risk.statute.act} — ${risk.statute.title}`);
    }
  }
  lines.push("");
}

function appendDeadlines(lines: string[], obligations: Obligation[], t: T): void {
  if (obligations.length === 0) return;
  pushSectionHeader(lines, t("exportDeadlinesSection"));
  for (const ob of obligations) {
    const deadline = formatDeadline(ob.deadline);
    lines.push(`• ${ob.party}: ${ob.action} [${ob.clauseId}] — ${deadline}`);
  }
  lines.push("");
}

function appendChecklist(lines: string[], checklist: string[], t: T): void {
  if (checklist.length === 0) return;
  pushSectionHeader(lines, t("exportChecklistSection"));
  for (const item of checklist) {
    lines.push(`☐ ${item}`);
  }
  lines.push("");
}

function appendQuestions(lines: string[], questions: string[], t: T): void {
  if (questions.length === 0) return;
  pushSectionHeader(lines, t("exportQuestionsSection"));
  for (const question of questions) {
    lines.push(`• ${question}`);
  }
  lines.push("");
}

function formatDeadline(deadline: {
  kind: string;
  days?: number;
  from?: string;
  date?: string;
}): string {
  if (deadline.kind === "absolute" && deadline.date) return deadline.date;
  if (deadline.kind === "relative" && typeof deadline.days === "number" && deadline.from) {
    return `${deadline.days} days from ${deadline.from}`;
  }
  return "unspecified";
}

/** Build a plain-text lawyer summary from the analysis result. */
export function formatSummaryText(result: AnalysisResult, t: T): string {
  const lines: string[] = [];
  const { brief } = result;

  lines.push(t("exportSummaryHeading"));
  lines.push(`${t("resultModel")}: ${result.model}`);
  lines.push("");

  appendSummary(lines, brief.summary, t);
  appendRisks(lines, brief.risks, t);
  appendDeadlines(lines, brief.obligations, t);
  appendChecklist(lines, brief.checklist, t);
  appendQuestions(lines, brief.questionsForLawyer, t);

  pushSectionHeader(lines, t("exportDisclaimerSection"));
  lines.push(t("exportDisclaimer"));

  return lines.join("\n");
}
