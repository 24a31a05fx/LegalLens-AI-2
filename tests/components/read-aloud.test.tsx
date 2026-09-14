// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "vitest-axe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReadAloud } from "@/components/analyze/read-aloud";
import { renderWithLocale } from "@/tests/components/helpers";
import * as speechModule from "@/lib/client/speech";

describe("ReadAloud component", () => {
  let speakSpy: ReturnType<typeof vi.spyOn>;
  let pauseSpy: ReturnType<typeof vi.spyOn>;
  let resumeSpy: ReturnType<typeof vi.spyOn>;
  let stopSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.spyOn(speechModule, "isSpeechSynthesisSupported").mockReturnValue(true);
    speakSpy = vi.spyOn(speechModule, "speakText").mockImplementation(() => null);
    pauseSpy = vi.spyOn(speechModule, "pauseSpeech").mockImplementation(() => undefined);
    resumeSpy = vi.spyOn(speechModule, "resumeSpeech").mockImplementation(() => undefined);
    stopSpy = vi.spyOn(speechModule, "stopSpeech").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders read aloud button in idle state and passes accessibility check", async () => {
    const { container } = renderWithLocale(<ReadAloud text="Legal text to read" />);
    expect(screen.getByRole("button", { name: "Read aloud" })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("transitions between playing, paused, and stopped states", async () => {
    renderWithLocale(<ReadAloud text="Legal text to read" />);

    // Click Read aloud -> playing
    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    expect(speakSpy).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    // Click Pause -> paused
    await userEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(pauseSpy).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    // Click Resume -> playing
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(resumeSpy).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

    // Click Stop -> idle
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stopSpy).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Read aloud" })).toBeInTheDocument();
  });

  it("can stop directly from paused state", async () => {
    renderWithLocale(<ReadAloud text="Legal text to read" />);
    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    await userEvent.click(screen.getByRole("button", { name: "Pause" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stopSpy).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Read aloud" })).toBeInTheDocument();
  });

  it("resets to idle when onEnd fires", async () => {
    speakSpy.mockImplementation(({ onEnd }: speechModule.SpeakOptions) => {
      onEnd?.();
      return null;
    });

    renderWithLocale(<ReadAloud text="Legal text to read" />);
    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    expect(screen.getByRole("button", { name: "Read aloud" })).toBeInTheDocument();
  });

  it("resets to idle when onError fires", async () => {
    speakSpy.mockImplementation(({ onError }: speechModule.SpeakOptions) => {
      onError?.(new Error("speech failed"));
      return null;
    });

    renderWithLocale(<ReadAloud text="Legal text to read" />);
    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    expect(screen.getByRole("button", { name: "Read aloud" })).toBeInTheDocument();
  });

  it("displays unsupported message when speech synthesis is not supported", () => {
    vi.spyOn(speechModule, "isSpeechSynthesisSupported").mockReturnValue(false);
    renderWithLocale(<ReadAloud text="Legal text to read" />);
    expect(screen.getByText("Your browser does not support text-to-speech.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Read aloud" })).toBeNull();
  });

  it("stops speech on unmount", () => {
    const { unmount } = renderWithLocale(<ReadAloud text="Legal text to read" />);
    unmount();
    expect(stopSpy).toHaveBeenCalled();
  });
});
