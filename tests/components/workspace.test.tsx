// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnalyzeWorkspace,
  isStoredAnalysis,
  textFromClauses,
  todayIso,
} from "@/components/analyze/workspace";
import { resetAnalysisStore } from "@/lib/client/analysis-store";
import { FIXTURE_RESPONSE, fetchJson, renderWithLocale } from "@/tests/components/helpers";

vi.mock("@ai-sdk/react", () => ({
  useChat: () => ({ messages: [], sendMessage: vi.fn(), status: "ready", error: undefined }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetAnalysisStore();
});

describe("isStoredAnalysis and todayIso", () => {
  it("accepts the stored shape only", () => {
    expect(isStoredAnalysis(null)).toBe(false);
    expect(isStoredAnalysis("x")).toBe(false);
    expect(isStoredAnalysis({ documentText: "d", state: "", response: null })).toBe(false);
    expect(isStoredAnalysis({ documentText: "d", state: "", response: FIXTURE_RESPONSE })).toBe(
      true,
    );
  });

  it("rebuilds text from clauses for PDF uploads", () => {
    expect(textFromClauses(FIXTURE_RESPONSE)).toContain("1. Term\nThe tenancy");
  });

  it("formats today as an ISO date in the user's own calendar", () => {
    expect(todayIso(new Date(2026, 8, 13, 23, 30))).toBe("2026-09-13");
    expect(todayIso(new Date(2026, 0, 1, 0, 5))).toBe("2026-01-01");
  });
});

describe("AnalyzeWorkspace", () => {
  it("submits a sample, shows the result, focuses its heading and stores it", async () => {
    vi.stubGlobal("fetch", vi.fn(fetchJson(FIXTURE_RESPONSE)));
    renderWithLocale(<AnalyzeWorkspace />);
    await userEvent.click(screen.getByRole("button", { name: "Rent agreement" }));
    await userEvent.click(screen.getByRole("button", { name: "Explain this document" }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 2, name: "What this document says" }),
      ).toBeInTheDocument(),
    );
    await waitFor(() => expect(document.activeElement?.id).toBe("result-heading"));
    expect(JSON.parse(window.sessionStorage.getItem("legallens.analysis") ?? "null")).toMatchObject(
      {
        state: "Karnataka",
      },
    );
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(call[0]).toBe("/api/analyze");
    expect(JSON.parse(call[1].body as string)).toMatchObject({ locale: "en" });
  });

  it("sends a PDF as multipart and keeps the extracted text for questions", async () => {
    vi.stubGlobal("fetch", vi.fn(fetchJson(FIXTURE_RESPONSE)));
    renderWithLocale(<AnalyzeWorkspace />);
    const file = new File(["%PDF-1.4"], "a.pdf", { type: "application/pdf" });
    await userEvent.upload(screen.getByLabelText("Or upload a PDF or a photo"), file);
    await userEvent.click(screen.getByRole("button", { name: "Explain this document" }));
    await waitFor(() =>
      expect(screen.getByText("The tenancy lasts eleven months.")).toBeInTheDocument(),
    );
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(call[1].body).toBeInstanceOf(FormData);
    const stored = JSON.parse(window.sessionStorage.getItem("legallens.analysis") ?? "{}");
    expect(stored.documentText).toContain("1. Term");
  });

  it("keeps the state the server settled on for the questions panel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(fetchJson({ ...FIXTURE_RESPONSE, jurisdiction: { state: "Goa", basis: "document" } })),
    );
    renderWithLocale(<AnalyzeWorkspace />);
    await userEvent.click(screen.getByRole("button", { name: "Legal notice from a landlord" }));
    await userEvent.click(screen.getByRole("button", { name: "Explain this document" }));
    await waitFor(() =>
      expect(screen.getByText("Goa, guessed from the document")).toBeInTheDocument(),
    );
    const stored = JSON.parse(window.sessionStorage.getItem("legallens.analysis") ?? "{}");
    expect(stored.state).toBe("Goa");
  });

  it("does not show transcription or unreadable warnings for normal direct text input", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        fetchJson({
          ...FIXTURE_RESPONSE,
          source: "text",
          isTranscribed: false,
          hasUnreadableSections: false,
          result: {
            ...FIXTURE_RESPONSE.result,
            isTranscribed: false,
            hasUnreadableSections: false,
          },
        }),
      ),
    );
    renderWithLocale(<AnalyzeWorkspace />);
    await userEvent.click(screen.getByRole("button", { name: "Rent agreement" }));
    await userEvent.click(screen.getByRole("button", { name: "Explain this document" }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 2, name: "What this document says" }),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/transcribed from your scan or photo/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/portions of this document were marked as unreadable/i),
    ).not.toBeInTheDocument();
  });

  it("warns when the text was transcribed from a scan or photo even with no unreadable marker", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        fetchJson({
          ...FIXTURE_RESPONSE,
          source: "transcription",
          isTranscribed: true,
          hasUnreadableSections: false,
          result: {
            ...FIXTURE_RESPONSE.result,
            isTranscribed: true,
            hasUnreadableSections: false,
          },
          jurisdiction: { state: null, basis: "none" },
        }),
      ),
    );
    renderWithLocale(<AnalyzeWorkspace />);
    const file = new File([new Uint8Array(8)], "page.jpg", { type: "image/jpeg" });
    await userEvent.upload(screen.getByLabelText("Or upload a PDF or a photo"), file);
    await userEvent.click(screen.getByRole("button", { name: "Explain this document" }));
    await waitFor(() =>
      expect(screen.getByText(/transcribed from your scan or photo/)).toBeInTheDocument(),
    );
    // Warning should tell user to check dates, amounts, etc.
    expect(
      screen.getByText(/dates, amounts, names, percentages, and clause numbers/i),
    ).toBeInTheDocument();
    // But unreadable section alert is NOT shown
    expect(
      screen.queryByText(/portions of this document were marked as unreadable/i),
    ).not.toBeInTheDocument();
  });

  it("shows both transcription warning and unreadable sections warning when unreadable sections are flagged", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        fetchJson({
          ...FIXTURE_RESPONSE,
          source: "transcription",
          isTranscribed: true,
          hasUnreadableSections: true,
          result: {
            ...FIXTURE_RESPONSE.result,
            isTranscribed: true,
            hasUnreadableSections: true,
          },
          jurisdiction: { state: null, basis: "none" },
        }),
      ),
    );
    renderWithLocale(<AnalyzeWorkspace />);
    const file = new File([new Uint8Array(8)], "page.jpg", { type: "image/jpeg" });
    await userEvent.upload(screen.getByLabelText("Or upload a PDF or a photo"), file);
    await userEvent.click(screen.getByRole("button", { name: "Explain this document" }));
    await waitFor(() =>
      expect(screen.getByText(/transcribed from your scan or photo/)).toBeInTheDocument(),
    );
    expect(screen.getByText(/portions of the scan or photo were unreadable/i)).toBeInTheDocument();
  });

  it("shows a translated error when the API refuses", async () => {
    vi.stubGlobal("fetch", vi.fn(fetchJson({ error: "rate_limited" }, 429)));
    renderWithLocale(<AnalyzeWorkspace />);
    await userEvent.click(screen.getByRole("button", { name: "Legal notice from a landlord" }));
    await userEvent.click(screen.getByRole("button", { name: "Explain this document" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Too many requests"));
  });

  it("shows countdown when rate-limited error includes retry-after and counts down", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "rate_limited" }), {
            status: 429,
            headers: { "Retry-After": "2" },
          }),
      ),
    );
    renderWithLocale(<AnalyzeWorkspace />);
    await userEvent.click(screen.getByRole("button", { name: "Legal notice from a landlord" }));
    await userEvent.click(screen.getByRole("button", { name: "Explain this document" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Too many requests. Please try again in 2 seconds.",
      ),
    );
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/1 seconds?/), {
      timeout: 3000,
    });
    await waitFor(
      () => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Too many requests. Please wait a minute and try again.",
        );
      },
      { timeout: 3000 },
    );
  }, 10_000);

  it("restores the previous analysis from session storage", () => {
    window.sessionStorage.setItem(
      "legallens.analysis",
      JSON.stringify({ response: FIXTURE_RESPONSE, documentText: "doc", state: "Kerala" }),
    );
    renderWithLocale(<AnalyzeWorkspace />);
    expect(
      screen.getByRole("heading", { level: 2, name: "What this document says" }),
    ).toBeInTheDocument();
  });
});
