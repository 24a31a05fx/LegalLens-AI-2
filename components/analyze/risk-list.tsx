"use client";

import { useState } from "react";
import { useLocale, useT } from "@/components/locale-provider";
import { ClauseLink } from "@/components/analyze/clause-link";
import { Button } from "@/components/ui/button";
import { fetchDraft } from "@/lib/client/api";
import type { NegotiationDraft, RiskWithStatute, Severity } from "@/lib/analysis/schemas";
import type { ParsedDocument } from "@/lib/document/types";
import type { TranslationKey } from "@/lib/i18n";

const SEVERITY_STYLE: Record<Severity, string> = {
  low: "bg-info-bg text-info-text",
  medium: "bg-warn-bg text-warn-text",
  high: "bg-danger-bg text-danger-text",
};

const SEVERITY_EDGE: Record<Severity, string> = {
  low: "border-l-info-text",
  medium: "border-l-warn-text",
  high: "border-l-danger-text",
};

const SEVERITY_KEY: Record<Severity, TranslationKey> = {
  low: "severityLow",
  medium: "severityMedium",
  high: "severityHigh",
};

export interface RiskListProps {
  document: ParsedDocument;
  risks: RiskWithStatute[];
  /** The state whose law was searched, so an empty search can say so. */
  state: string | null;
}

interface DraftDisplayProps {
  draft: NegotiationDraft;
  onClose: () => void;
}

function DraftDisplay({ draft, onClose }: DraftDisplayProps) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(draft.proposedChange);
      setCopied(true);
    } catch {
      // Clipboard write fallback
    }
  }

  return (
    <div className="mt-3 flex flex-col gap-2 rounded-lg border border-accent/30 bg-accent-soft p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-text">{t("draftProposedChange")}</span>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={handleCopy}
            className="min-h-8 px-2.5 py-1 text-xs"
          >
            {copied ? t("draftCopied") : t("draftCopy")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            className="min-h-8 px-2.5 py-1 text-xs"
          >
            {t("draftClose")}
          </Button>
        </div>
      </div>
      <p className="whitespace-pre-wrap rounded border border-line bg-surface p-2.5 font-mono text-xs text-text">
        {draft.proposedChange}
      </p>
      <p className="text-xs text-muted">
        <span className="font-medium text-text">{t("draftExplanation")}: </span>
        {draft.explanation}
      </p>
      <p className="border-t border-line/50 pt-1.5 text-xs italic text-muted">
        {t("draftDisclaimer")}
      </p>
    </div>
  );
}

interface RiskDraftSectionProps {
  document: ParsedDocument;
  risk: RiskWithStatute;
}

function RiskDraftSection({ document, risk }: RiskDraftSectionProps) {
  const t = useT();
  const { locale } = useLocale();
  const [draft, setDraft] = useState<NegotiationDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function handleDraft() {
    setLoading(true);
    setError(false);
    try {
      const clause = document.clauses.find((c) => c.id === risk.clauseId);
      const res = await fetchDraft({
        clauseId: risk.clauseId,
        clauseText: clause?.text ?? "",
        riskTitle: risk.title,
        riskExplanation: risk.explanation,
        locale,
        validClauseIds: document.clauses.map((c) => c.id),
      });
      setDraft(res);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-3 print:hidden">
      {!draft ? (
        <Button
          type="button"
          variant="secondary"
          onClick={handleDraft}
          disabled={loading}
          className="min-h-8 px-3 py-1.5 text-xs"
        >
          {loading ? t("drafting") : t("draftNegotiation")}
        </Button>
      ) : null}
      {error ? <p className="mt-1 text-xs text-danger-text">{t("draftError")}</p> : null}
      {draft ? <DraftDisplay draft={draft} onClose={() => setDraft(null)} /> : null}
    </div>
  );
}

interface RiskItemProps {
  document: ParsedDocument;
  risk: RiskWithStatute;
  notFound: string;
}

function RiskItem({ document, risk, notFound }: RiskItemProps) {
  const t = useT();
  return (
    <li
      className={`rounded-lg border border-line border-l-4 bg-surface p-4 ${SEVERITY_EDGE[risk.severity]}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded px-2 py-0.5 text-sm font-medium ${SEVERITY_STYLE[risk.severity]}`}
        >
          {t(SEVERITY_KEY[risk.severity])}
        </span>
        <h4 className="font-semibold">{risk.title}</h4>
        <ClauseLink document={document} clauseId={risk.clauseId} />
      </div>
      <p className="mt-2 break-words">{risk.explanation}</p>
      {risk.statute ? (
        <p className="mt-2 text-sm">
          <span className="font-medium">{t("statuteLabel")}:</span> {risk.statute.act},{" "}
          {risk.statute.title}.{" "}
          <a href={risk.statute.url} target="_blank" rel="noopener noreferrer">
            {t("statuteSource")}
          </a>{" "}
          <span className="text-muted">{t("statuteCaveat")}</span>
        </p>
      ) : null}
      {!risk.statute && risk.statuteQuery ? (
        <p className="mt-2 text-sm text-muted">
          <span className="font-medium">{t("statuteLabel")}:</span> {notFound}
        </p>
      ) : null}
      <RiskDraftSection document={document} risk={risk} />
    </li>
  );
}

/** Risks, each tied to its clause and, when found, to the governing statute, with negotiation draft support. */
export function RiskList({ document, risks, state }: RiskListProps) {
  const t = useT();
  const notFound = state ? t("statuteNotFoundState", { state }) : t("statuteNotFound");
  return (
    <ul className="flex flex-col gap-3">
      {risks.map((risk, index) => (
        <RiskItem
          key={`${risk.clauseId}-${index}`}
          document={document}
          risk={risk}
          notFound={notFound}
        />
      ))}
    </ul>
  );
}
