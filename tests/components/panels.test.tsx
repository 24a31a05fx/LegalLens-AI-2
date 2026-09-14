// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AskPanel } from "@/components/analyze/ask-panel";
import { LegalAidPanel } from "@/components/analyze/legal-aid-panel";
import { FIXTURE_DOCUMENT, renderWithLocale } from "@/tests/components/helpers";
import * as voiceModule from "@/lib/client/voice-input";

const chat = {
  messages: [] as Array<{
    id: string;
    role: string;
    parts: Array<{ type: string; text?: string; output?: unknown }>;
  }>,
  sendMessage: vi.fn(),
  status: "ready",
  error: undefined as Error | undefined,
};

vi.mock("@ai-sdk/react", () => ({ useChat: () => chat }));

describe("LegalAidPanel", () => {
  it("reports likely eligibility once a category is ticked", async () => {
    renderWithLocale(<LegalAidPanel />);
    expect(screen.getByRole("status")).toHaveTextContent("None selected");
    await userEvent.click(screen.getByLabelText(/I am a woman or a child/));
    expect(screen.getByRole("status")).toHaveTextContent("may be eligible");
    expect(screen.getByRole("link", { name: "Read Section 12" })).toHaveAttribute(
      "href",
      expect.stringContaining("section/12"),
    );
  });
});

describe("AskPanel", () => {
  it("sends a trimmed question and clears the box", async () => {
    chat.messages = [];
    chat.status = "ready";
    renderWithLocale(<AskPanel documentText="doc" document={FIXTURE_DOCUMENT} state="" />);
    const box = screen.getByLabelText("Your question");
    expect(screen.getByRole("button", { name: "Ask" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.type(box, "  Can I leave early?  ");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(chat.sendMessage).toHaveBeenCalledWith({ text: "Can I leave early?" });
    expect(box).toHaveValue("");
  });

  it("renders the conversation, a thinking state and errors", () => {
    chat.messages = [
      { id: "1", role: "user", parts: [{ type: "text", text: "Q?" }] },
      {
        id: "2",
        role: "assistant",
        parts: [
          { type: "text", text: "A. See [c2] and [c99]." },
          { type: "tool-lookupStatute", output: { found: false } },
          {
            type: "tool-lookupStatute",
            output: {
              found: true,
              act: "The Transfer of Property Act, 1882",
              section: "Relief against forfeiture",
              url: "https://indiacode.ecourtsindia.com/tp-act/section/114/",
            },
          },
          {
            type: "tool-lookupStatute",
            output: {
              found: true,
              act: "The Indian Contract Act, 1872",
              section: "Penalty",
              url: "https://indiacode.ecourtsindia.com/contract-act/section/74/",
            },
          },
        ],
      },
    ];
    chat.status = "streaming";
    chat.error = new Error("boom");
    renderWithLocale(<AskPanel documentText="doc" document={FIXTURE_DOCUMENT} state="Kerala" />);
    expect(screen.getByText("Q?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See clause: 1. Term" })).toHaveAttribute(
      "href",
      "#clause-c2",
    );
    expect(screen.getByText(/\[c99\]/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: "The Transfer of Property Act, 1882, Relief against forfeiture",
      }),
    ).toHaveAttribute("href", "https://indiacode.ecourtsindia.com/tp-act/section/114/");
    expect(screen.getByText(/Sources:/).parentElement).toHaveTextContent(
      "; The Indian Contract Act",
    );
    expect(screen.getByText("Thinking…")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("busy right now");
    expect(screen.getByRole("button", { name: "Ask" })).toHaveAttribute("aria-disabled", "true");
  });

  it("announces a finished answer once, and shows nothing for answers without sources", () => {
    chat.messages = [
      { id: "1", role: "user", parts: [{ type: "text", text: "Q?" }] },
      { id: "2", role: "assistant", parts: [{ type: "text", text: "Plain answer." }] },
    ];
    chat.status = "ready";
    chat.error = undefined;
    renderWithLocale(<AskPanel documentText="doc" document={FIXTURE_DOCUMENT} state="" />);
    expect(screen.getByText("Answer ready")).toBeInTheDocument();
    expect(screen.queryByText(/Sources:/)).toBeNull();
  });

  it("ignores an empty submission", () => {
    chat.messages = [];
    chat.status = "ready";
    chat.error = undefined;
    chat.sendMessage.mockClear();
    renderWithLocale(<AskPanel documentText="doc" document={FIXTURE_DOCUMENT} state="" />);
    fireEvent.submit(
      screen.getByRole("button", { name: "Ask" }).closest("form") as HTMLFormElement,
    );
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it("ignores a submit while a reply is streaming", async () => {
    chat.messages = [];
    chat.status = "streaming";
    chat.error = undefined;
    chat.sendMessage.mockClear();
    renderWithLocale(<AskPanel documentText="doc" document={FIXTURE_DOCUMENT} state="" />);
    await userEvent.type(screen.getByLabelText("Your question"), "Q{enter}");
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it("hides voice input button when unsupported", () => {
    vi.spyOn(voiceModule, "isVoiceSupported").mockReturnValue(false);
    renderWithLocale(<AskPanel documentText="doc" document={FIXTURE_DOCUMENT} state="" />);
    expect(screen.queryByRole("button", { name: /Voice input/i })).toBeNull();
  });

  it("shows voice input button when supported and captures spoken question", async () => {
    vi.spyOn(voiceModule, "isVoiceSupported").mockReturnValue(true);
    let capturedOptions: voiceModule.StartVoiceRecognitionOptions | undefined;
    const stopFn = vi.fn();
    vi.spyOn(voiceModule, "startVoiceRecognition").mockImplementation((options) => {
      capturedOptions = options;
      return { stop: stopFn };
    });

    renderWithLocale(<AskPanel documentText="doc" document={FIXTURE_DOCUMENT} state="" />);
    const voiceButton = screen.getByRole("button", { name: /Voice input/i });
    expect(voiceButton).toBeInTheDocument();
    expect(voiceButton).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(voiceButton);
    expect(voiceModule.startVoiceRecognition).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Listening/i })).toBeInTheDocument();

    act(() => {
      capturedOptions?.onResult("What are my obligations?");
    });
    const box = screen.getByLabelText("Your question");
    expect(box).toHaveValue("What are my obligations?");
    expect(screen.getByRole("button", { name: /Voice input/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Voice input/i }));
    act(() => {
      capturedOptions?.onResult("and what about deposit?");
    });
    expect(box).toHaveValue("What are my obligations? and what about deposit?");
  });

  it("allows stopping voice listening by clicking the button again", async () => {
    vi.spyOn(voiceModule, "isVoiceSupported").mockReturnValue(true);
    const stopFn = vi.fn();
    vi.spyOn(voiceModule, "startVoiceRecognition").mockReturnValue({ stop: stopFn });

    renderWithLocale(<AskPanel documentText="doc" document={FIXTURE_DOCUMENT} state="" />);
    const voiceButton = screen.getByRole("button", { name: /Voice input/i });
    await userEvent.click(voiceButton);

    const listeningButton = screen.getByRole("button", { name: /Listening/i });
    await userEvent.click(listeningButton);
    expect(stopFn).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Voice input/i })).toBeInTheDocument();
  });

  it("resets listening state on voice recognition error or end", async () => {
    vi.spyOn(voiceModule, "isVoiceSupported").mockReturnValue(true);
    let capturedOptions: voiceModule.StartVoiceRecognitionOptions | undefined;
    vi.spyOn(voiceModule, "startVoiceRecognition").mockImplementation((options) => {
      capturedOptions = options;
      return { stop: vi.fn() };
    });

    renderWithLocale(<AskPanel documentText="doc" document={FIXTURE_DOCUMENT} state="" />);
    await userEvent.click(screen.getByRole("button", { name: /Voice input/i }));
    expect(screen.getByRole("button", { name: /Listening/i })).toBeInTheDocument();

    act(() => {
      capturedOptions?.onError?.("network");
    });
    expect(screen.getByRole("button", { name: /Voice input/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Voice input/i }));
    act(() => {
      capturedOptions?.onEnd?.();
    });
    expect(screen.getByRole("button", { name: /Voice input/i })).toBeInTheDocument();
  });
});
