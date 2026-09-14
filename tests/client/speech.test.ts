// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isSpeechSynthesisSupported,
  pauseSpeech,
  resumeSpeech,
  speakText,
  stopSpeech,
} from "@/lib/client/speech";

describe("speech synthesis utility", () => {
  const originalSpeechSynthesis = window.speechSynthesis;
  const originalUtterance = window.SpeechSynthesisUtterance;

  let mockSpeak: ReturnType<typeof vi.fn>;
  let mockCancel: ReturnType<typeof vi.fn>;
  let mockPause: ReturnType<typeof vi.fn>;
  let mockResume: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockSpeak = vi.fn();
    mockCancel = vi.fn();
    mockPause = vi.fn();
    mockResume = vi.fn();

    // Mock SpeechSynthesisUtterance
    class MockUtterance {
      text: string;
      lang = "";
      onend: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: MockUtterance,
      writable: true,
      configurable: true,
    });

    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak: mockSpeak,
        cancel: mockCancel,
        pause: mockPause,
        resume: mockResume,
      },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "speechSynthesis", {
      value: originalSpeechSynthesis,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: originalUtterance,
      writable: true,
      configurable: true,
    });
  });

  it("detects speech synthesis support", () => {
    expect(isSpeechSynthesisSupported()).toBe(true);
  });

  it("handles speech synthesis in English and triggers callbacks", () => {
    const onEnd = vi.fn();
    const onError = vi.fn();

    const utterance = speakText({
      text: "Hello legal world",
      locale: "en",
      onEnd,
      onError,
    });

    expect(mockCancel).toHaveBeenCalled();
    expect(mockSpeak).toHaveBeenCalledWith(utterance);
    expect(utterance?.lang).toBe("en-IN");
    expect(utterance?.text).toBe("Hello legal world");

    // Trigger end callback
    utterance?.onend?.(new Event("end") as SpeechSynthesisEvent);
    expect(onEnd).toHaveBeenCalledTimes(1);

    // Trigger error callback
    utterance?.onerror?.(new Event("error") as SpeechSynthesisErrorEvent);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("sets Hindi BCP 47 language tag for Hindi locale", () => {
    const utterance = speakText({
      text: "नमस्ते",
      locale: "hi",
    });
    expect(utterance?.lang).toBe("hi-IN");
  });

  it("handles pause, resume, and stop controls", () => {
    pauseSpeech();
    expect(mockPause).toHaveBeenCalledTimes(1);

    resumeSpeech();
    expect(mockResume).toHaveBeenCalledTimes(1);

    stopSpeech();
    expect(mockCancel).toHaveBeenCalledTimes(1);
  });

  it("catches speak errors and calls onError", () => {
    mockSpeak.mockImplementationOnce(() => {
      throw new Error("Speech synthesis failed");
    });
    const onError = vi.fn();
    const result = speakText({
      text: "Failing text",
      locale: "en",
      onError,
    });
    expect(result).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
  });

  it("catches speak errors without crashing when onError is not provided", () => {
    mockSpeak.mockImplementationOnce(() => {
      throw new Error("Speech synthesis failed");
    });
    const result = speakText({
      text: "Failing text",
      locale: "en",
    });
    expect(result).toBeNull();
  });

  it("gracefully handles unsupported environment", () => {
    Object.defineProperty(window, "speechSynthesis", {
      value: undefined,
      writable: true,
      configurable: true,
    });

    expect(isSpeechSynthesisSupported()).toBe(false);

    const onEnd = vi.fn();
    const result = speakText({ text: "Test", locale: "en", onEnd });
    expect(result).toBeNull();
    expect(onEnd).not.toHaveBeenCalled();

    // pause/resume/stop should no-op
    expect(() => pauseSpeech()).not.toThrow();
    expect(() => resumeSpeech()).not.toThrow();
    expect(() => stopSpeech()).not.toThrow();
  });
});
