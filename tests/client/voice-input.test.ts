// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isVoiceSupported,
  startVoiceRecognition,
  type SpeechRecognitionEventLike,
} from "@/lib/client/voice-input";

describe("voice input recognition utility", () => {
  let mockStart: ReturnType<typeof vi.fn>;
  let mockStop: ReturnType<typeof vi.fn>;
  let mockAbort: ReturnType<typeof vi.fn>;
  let instance: {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    abort: ReturnType<typeof vi.fn>;
    onresult: ((e: SpeechRecognitionEventLike) => void) | null;
    onerror: ((e: { error: string }) => void) | null;
    onend: (() => void) | null;
  };

  beforeEach(() => {
    mockStart = vi.fn();
    mockStop = vi.fn();
    mockAbort = vi.fn();

    const captureInstance = (rec: unknown) => {
      instance = rec as typeof instance;
    };

    class MockSpeechRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      start = mockStart;
      stop = mockStop;
      abort = mockAbort;
      onresult = null;
      onerror = null;
      onend = null;
      constructor() {
        captureInstance(this);
      }
    }

    Object.defineProperty(window, "SpeechRecognition", {
      value: MockSpeechRecognition,
      writable: true,
      configurable: true,
    });
    delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
  });

  afterEach(() => {
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
    delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
  });

  it("detects support via window.SpeechRecognition", () => {
    expect(isVoiceSupported()).toBe(true);
  });

  it("detects support via window.webkitSpeechRecognition fallback", () => {
    const Recognition = (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition;
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
    Object.defineProperty(window, "webkitSpeechRecognition", {
      value: Recognition,
      writable: true,
      configurable: true,
    });
    expect(isVoiceSupported()).toBe(true);
  });

  it("reports unsupported when recognition constructors are absent", () => {
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
    expect(isVoiceSupported()).toBe(false);
    expect(startVoiceRecognition({ locale: "en", onResult: vi.fn() })).toBeNull();
  });

  it("reports unsupported when window is undefined", () => {
    const origWindow = globalThis.window;
    try {
      // @ts-expect-error test headless environment
      delete globalThis.window;
      expect(isVoiceSupported()).toBe(false);
      expect(startVoiceRecognition({ locale: "en", onResult: vi.fn() })).toBeNull();
    } finally {
      globalThis.window = origWindow;
    }
  });

  it("starts recognition with English locale and triggers onResult and onEnd", () => {
    const onResult = vi.fn();
    const onError = vi.fn();
    const onEnd = vi.fn();

    const handle = startVoiceRecognition({
      locale: "en",
      onResult,
      onError,
      onEnd,
    });

    expect(handle).not.toBeNull();
    expect(instance.lang).toBe("en-IN");
    expect(mockStart).toHaveBeenCalledTimes(1);

    // Simulate result event
    const event = {
      results: {
        length: 1,
        0: {
          isFinal: true,
          length: 1,
          0: { transcript: "  What is the rent?  ", confidence: 0.95 },
        },
      },
    } as unknown as SpeechRecognitionEventLike;

    instance.onresult?.(event);
    expect(onResult).toHaveBeenCalledWith("What is the rent?");

    // Simulate onend event
    instance.onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);

    // Call stop handle
    handle?.stop();
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  it("starts recognition with Hindi locale", () => {
    const onResult = vi.fn();
    startVoiceRecognition({ locale: "hi", onResult });
    expect(instance.lang).toBe("hi-IN");
  });

  it("handles speech recognition errors", () => {
    const onError = vi.fn();
    startVoiceRecognition({ locale: "en", onResult: vi.fn(), onError });
    instance.onerror?.({ error: "not-allowed" });
    expect(onError).toHaveBeenCalledWith("not-allowed");
  });

  it("handles missing alt or transcript gracefully", () => {
    const onResult = vi.fn();
    startVoiceRecognition({ locale: "en", onResult });

    const emptyEvent = {
      results: {
        length: 0,
      },
    } as unknown as SpeechRecognitionEventLike;

    instance.onresult?.(emptyEvent);
    expect(onResult).not.toHaveBeenCalled();
  });

  it("catches start errors and reports them", () => {
    mockStart.mockImplementationOnce(() => {
      throw new Error("Cannot start microphone");
    });
    const onError = vi.fn();
    const handle = startVoiceRecognition({ locale: "en", onResult: vi.fn(), onError });
    expect(handle).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining("Cannot start microphone"));
  });

  it("handles stop throwing an error gracefully", () => {
    mockStop.mockImplementationOnce(() => {
      throw new Error("Already stopped");
    });
    const handle = startVoiceRecognition({ locale: "en", onResult: vi.fn() });
    expect(() => handle?.stop()).not.toThrow();
  });
});
