import type { Locale } from "@/lib/i18n";

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.speechSynthesis !== "undefined" &&
    window.speechSynthesis !== null &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

export interface SpeakOptions {
  text: string;
  locale: Locale;
  onEnd?: () => void;
  onError?: (error: unknown) => void;
}

export function speakText({
  text,
  locale,
  onEnd,
  onError,
}: SpeakOptions): SpeechSynthesisUtterance | null {
  if (!isSpeechSynthesisSupported()) {
    return null;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale === "hi" ? "hi-IN" : "en-IN";
    if (onEnd) {
      utterance.onend = () => onEnd();
    }
    if (onError) {
      utterance.onerror = (e) => onError(e);
    }
    window.speechSynthesis.speak(utterance);
    return utterance;
  } catch (error) {
    if (onError) {
      onError(error);
    }
    return null;
  }
}

export function pauseSpeech(): void {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.pause();
  }
}

export function resumeSpeech(): void {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.resume();
  }
}

export function stopSpeech(): void {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
}
