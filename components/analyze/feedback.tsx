"use client";

import { useState } from "react";
import { useT } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";

export interface FeedbackProps {
  analysisId?: string;
  onFeedback?: (sentiment: "helpful" | "unhelpful") => void;
}

export function Feedback({ onFeedback }: FeedbackProps) {
  const t = useT();
  const [selected, setSelected] = useState<"helpful" | "unhelpful" | null>(null);

  function handleClick(sentiment: "helpful" | "unhelpful") {
    setSelected(sentiment);
    onFeedback?.(sentiment);
  }

  return (
    <div
      role="region"
      aria-label={t("feedbackHelpful")}
      className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-4 print:hidden"
    >
      <span className="text-sm font-medium">{t("feedbackHelpful")}?</span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          aria-label={t("feedbackHelpful")}
          aria-pressed={selected === "helpful"}
          onClick={() => handleClick("helpful")}
          className={selected === "helpful" ? "border-accent bg-accent-soft font-bold" : ""}
        >
          <span aria-hidden="true">👍</span> {t("feedbackHelpful")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          aria-label={t("feedbackNotHelpfulLabel")}
          title={t("feedbackNotHelpfulLabel")}
          aria-pressed={selected === "unhelpful"}
          onClick={() => handleClick("unhelpful")}
          className={selected === "unhelpful" ? "border-accent bg-accent-soft font-bold" : ""}
        >
          <span aria-hidden="true">👎</span> {t("feedbackNotHelpful")}
        </Button>
      </div>
      {selected !== null ? (
        <p role="status" aria-live="polite" className="text-xs text-muted">
          {t("feedbackThanks")}
        </p>
      ) : null}
    </div>
  );
}
