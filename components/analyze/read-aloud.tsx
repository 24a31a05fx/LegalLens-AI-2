"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocale, useT } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import {
  isSpeechSynthesisSupported,
  pauseSpeech,
  resumeSpeech,
  speakText,
  stopSpeech,
} from "@/lib/client/speech";

export interface ReadAloudProps {
  text: string;
}

type PlayStatus = "idle" | "playing" | "paused";

const noopSubscribe = () => () => undefined;

interface ButtonGroupProps {
  status: PlayStatus;
  onPlay: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}

function ReadAloudButtons({ status, onPlay, onPause, onResume, onStop }: ButtonGroupProps) {
  const t = useT();

  if (status === "idle") {
    return (
      <Button type="button" variant="secondary" onClick={onPlay}>
        {t("readAloud")}
      </Button>
    );
  }

  const isPlaying = status === "playing";
  return (
    <>
      <Button type="button" variant="secondary" onClick={isPlaying ? onPause : onResume}>
        {isPlaying ? t("readAloudPause") : t("readAloudResume")}
      </Button>
      <Button type="button" variant="secondary" onClick={onStop}>
        {t("readAloudStop")}
      </Button>
    </>
  );
}

export function ReadAloud({ text }: ReadAloudProps) {
  const t = useT();
  const { locale } = useLocale();
  const supported = useSyncExternalStore(
    noopSubscribe,
    () => isSpeechSynthesisSupported(),
    () => false,
  );
  const [status, setStatus] = useState<PlayStatus>("idle");

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  if (!supported) {
    return (
      <aside aria-label={t("readAloud")} className="text-xs text-muted print:hidden">
        {t("readAloudUnsupported")}
      </aside>
    );
  }

  function handlePlay() {
    setStatus("playing");
    speakText({
      text,
      locale,
      onEnd: () => setStatus("idle"),
      onError: () => setStatus("idle"),
    });
  }

  return (
    <div
      className="flex flex-wrap items-center gap-2 print:hidden"
      role="region"
      aria-label={t("readAloud")}
    >
      <ReadAloudButtons
        status={status}
        onPlay={handlePlay}
        onPause={() => {
          pauseSpeech();
          setStatus("paused");
        }}
        onResume={() => {
          resumeSpeech();
          setStatus("playing");
        }}
        onStop={() => {
          stopSpeech();
          setStatus("idle");
        }}
      />
      <span className="sr-only" aria-live="polite">
        {status === "playing" ? t("readAloud") : status === "paused" ? t("readAloudPause") : ""}
      </span>
    </div>
  );
}
