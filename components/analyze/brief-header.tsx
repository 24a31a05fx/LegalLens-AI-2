"use client";

import { useState } from "react";
import { AtAGlance } from "@/components/analyze/at-a-glance";
import { useLocale, useT } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { Jurisdiction } from "@/lib/statute/resolve";
import type { AnalysisResult } from "@/lib/analysis/schemas";
import type { TranslationKey } from "@/lib/i18n";
import { stateName } from "@/lib/statute/jurisdiction";
import { formatSummaryText } from "@/lib/client/export-summary";

const LAWS_KEY: Record<Jurisdiction["basis"], TranslationKey> = {
  user: "resultLawsUser",
  location: "resultLawsLocation",
  document: "resultLawsDocument",
  none: "resultLawsNone",
};

export interface BriefHeaderProps {
  result: AnalysisResult;
  jurisdiction: Jurisdiction;
  resetDelayMs?: number;
}

/** Title plus the facts a reader should know before trusting the rest. */
export function BriefHeader({ result, jurisdiction, resetDelayMs = 2000 }: BriefHeaderProps) {
  const t = useT();
  const { locale } = useLocale();
  const { brief } = result;
  const [copied, setCopied] = useState(false);
  const laws = jurisdiction.state
    ? t(LAWS_KEY[jurisdiction.basis], { state: stateName(jurisdiction.state, locale) })
    : t("resultLawsNone");

  async function handleCopy() {
    try {
      const text = formatSummaryText(result, t);
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), resetDelayMs);
    } catch {
      // Graceful fallback
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium uppercase tracking-wide text-accent">
            {brief.documentType}
          </p>
          <h2 id="result-heading" tabIndex={-1} className="text-2xl font-bold sm:text-3xl">
            {t("resultHeading")}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button type="button" variant="secondary" onClick={handleCopy} aria-live="polite">
            {copied ? t("exportCopied") : t("copyAsText")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => window.print()}>
            {t("printBrief")}
          </Button>
        </div>
      </header>
      {result.analysisStatus === "partial" ? (
        <p
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          {t("analysisIncompleteNotice", { n: result.chunksFailed })}
        </p>
      ) : null}
      {result.analysisStatus === "failed" ? (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
        >
          {t("analysisFailedNotice")}
        </p>
      ) : null}
      <p className="rounded-lg bg-warn-bg px-3 py-2 text-sm text-warn-text">{t("resultNotice")}</p>
      <AtAGlance result={result} />
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="inline font-medium">{t("resultParties")}: </dt>
          <dd className="inline">{brief.parties.join(", ")}</dd>
        </div>
        <div>
          <dt className="inline font-medium">{t("resultLaws")}: </dt>
          <dd className="inline">{laws}</dd>
        </div>
        <div>
          <dt className="inline font-medium">{t("resultModel")}: </dt>
          <dd className="inline text-muted">{result.model}</dd>
        </div>
      </dl>
      {result.droppedCitations > 0 ? (
        <p className="text-sm">{t("resultDropped", { n: result.droppedCitations })}</p>
      ) : null}
    </Card>
  );
}
