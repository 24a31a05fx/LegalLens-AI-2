// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "vitest-axe";
import { describe, expect, it, vi } from "vitest";
import { AnalysisView } from "@/components/analyze/analysis-view";
import { Timeline } from "@/components/analyze/timeline";
import { renderToString } from "react-dom/server";
import { LocaleProvider, resetLocaleStore, writeLocale } from "@/components/locale-provider";
import { FIXTURE_DOCUMENT, FIXTURE_RESULT, renderWithLocale } from "@/tests/components/helpers";

vi.mock("@ai-sdk/react", () => ({
  useChat: () => ({ messages: [], sendMessage: vi.fn(), status: "ready", error: undefined }),
}));

const view = (
  <AnalysisView
    document={FIXTURE_DOCUMENT}
    result={FIXTURE_RESULT}
    jurisdiction={{ state: "Karnataka", basis: "user" }}
    documentText="doc"
    state="Karnataka"
    today="2026-09-13"
  />
);

describe("AnalysisView", () => {
  it("renders every section with clause citations and the statute link", async () => {
    const { container } = renderWithLocale(view);
    expect(
      screen.getByRole("heading", { level: 2, name: "What this document says" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "On this page" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "At a glance" })).toBeInTheDocument();
    expect(screen.getByText(/invented citation/)).toBeInTheDocument();
    expect(screen.getByText(/no matching provision for Karnataka/)).toBeInTheDocument();
    for (const name of [
      "In plain language",
      "Key terms",
      "Obligations and deadlines",
      "Things to watch",
      "Inconsistencies",
      "Options to consider",
      "Questions for a lawyer",
      "What to gather",
      "Free legal aid",
      "Ask about this document",
      "The clauses",
    ]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
    const citation = screen.getAllByRole("link", { name: "See clause: 3. Security deposit" })[0];
    expect(citation).toHaveAttribute("href", "#clause-c4");
    expect(container.querySelector("#clause-c4")).toHaveTextContent("security deposit");
    const statuteLink = screen.getByRole("link", { name: "Read the section on IndiaCode" });
    expect(statuteLink).toHaveAttribute("href", expect.stringContaining("indiacode"));
    expect(statuteLink).toHaveAttribute("target", "_blank");
    expect(statuteLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("High")).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  }, 30_000);

  it("renders a placeholder for the Q&A panel on the server and loads it only in the browser", async () => {
    const html = renderToString(<LocaleProvider>{view}</LocaleProvider>);
    expect(html).toContain("skeleton");
    expect(html).not.toContain("Your question");
    renderWithLocale(view);
    expect(
      await screen.findByLabelText("Your question", {}, { timeout: 10_000 }),
    ).toBeInTheDocument();
  }, 30_000);

  it("hides the dropped-citation note and empty sections when there is nothing to show", () => {
    renderWithLocale(
      <AnalysisView
        document={FIXTURE_DOCUMENT}
        jurisdiction={{ state: null, basis: "none" }}
        result={{
          ...FIXTURE_RESULT,
          droppedCitations: 0,
          brief: {
            ...FIXTURE_RESULT.brief,
            summary: [{ text: "No citations.", clauseIds: [], confidence: "high" }],
            keyTerms: [],
            obligations: [],
            risks: [],
            inconsistencies: [],
            nextSteps: [],
          },
        }}
        documentText="doc"
        state=""
        today="2026-09-13"
      />,
    );
    expect(screen.queryByText(/invented citation/)).toBeNull();
    expect(screen.getByText("No citations.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Key terms" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Options to consider" })).toBeNull();
  });

  it("renders a warning for low-confidence summary points and no warning for high-confidence points", () => {
    renderWithLocale(
      <AnalysisView
        document={FIXTURE_DOCUMENT}
        jurisdiction={{ state: null, basis: "none" }}
        result={{
          ...FIXTURE_RESULT,
          brief: {
            ...FIXTURE_RESULT.brief,
            summary: [
              { text: "Uncertain point.", clauseIds: ["c1"], confidence: "low" },
              { text: "Certain point.", clauseIds: ["c2"], confidence: "high" },
            ],
          },
        }}
        documentText="doc"
        state=""
        today="2026-09-13"
      />,
    );
    const note = screen.getByRole("note");
    expect(note).toBeInTheDocument();
    expect(note).toHaveTextContent("Double-check this with a lawyer.");
    expect(screen.getAllByRole("note")).toHaveLength(1);
  });

  it("renders the cross-reference notice when crossReferenceLimitation is present, and omits it when absent", () => {
    const { unmount } = renderWithLocale(
      <AnalysisView
        document={FIXTURE_DOCUMENT}
        jurisdiction={{ state: null, basis: "none" }}
        result={{
          ...FIXTURE_RESULT,
          crossReferenceLimitation: true,
        }}
        documentText="doc"
        state=""
        today="2026-09-13"
      />,
    );
    expect(
      screen.getByText(/This document was long enough to be analyzed in sections/),
    ).toBeInTheDocument();

    unmount();

    renderWithLocale(
      <AnalysisView
        document={FIXTURE_DOCUMENT}
        jurisdiction={{ state: null, basis: "none" }}
        result={{
          ...FIXTURE_RESULT,
          crossReferenceLimitation: false,
        }}
        documentText="doc"
        state=""
        today="2026-09-13"
      />,
    );
    expect(
      screen.queryByText(/This document was long enough to be analyzed in sections/),
    ).toBeNull();
  });

  it("renders partial analysis warning when analysisStatus is partial", () => {
    renderWithLocale(
      <AnalysisView
        document={FIXTURE_DOCUMENT}
        jurisdiction={{ state: null, basis: "none" }}
        result={{
          ...FIXTURE_RESULT,
          complete: false,
          chunksProcessed: 2,
          chunksTotal: 3,
          chunksFailed: 1,
          analysisStatus: "partial",
        }}
        documentText="doc"
        state=""
        today="2026-09-13"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/1 sections could not be analyzed/);
  });

  it("renders failed analysis warning when analysisStatus is failed", () => {
    renderWithLocale(
      <AnalysisView
        document={FIXTURE_DOCUMENT}
        jurisdiction={{ state: null, basis: "none" }}
        result={{
          ...FIXTURE_RESULT,
          complete: false,
          chunksProcessed: 0,
          chunksTotal: 2,
          chunksFailed: 2,
          analysisStatus: "failed",
        }}
        documentText="doc"
        state=""
        today="2026-09-13"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/no sections could be analyzed/);
  });
});

describe("Timeline", () => {
  it("asks for anchor dates, computes deadlines once entered, and orders items", async () => {
    renderWithLocale(
      <Timeline
        document={FIXTURE_DOCUMENT}
        obligations={FIXTURE_RESULT.brief.obligations}
        today="2026-09-13"
      />,
    );
    const list = screen.getByRole("list");
    const before = within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(before[0]).toContain("Sign the renewal");
    expect(before[0]).toContain("7 days left");
    expect(before[1]).toContain("Enter the date of");
    expect(before.at(-1)).toContain("No deadline stated");

    await userEvent.type(screen.getByLabelText("Date of termination or vacating"), "2026-09-01");
    const after = within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(
      after.some((text) => text?.includes("30 November 2026") && text.includes("78 days left")),
    ).toBe(true);
    await userEvent.clear(screen.getByLabelText("Date of termination or vacating"));
    expect(within(list).getAllByRole("listitem")[1]?.textContent).toContain("Enter the date of");
  });

  it("writes dates in Hindi when the interface is Hindi", () => {
    writeLocale("hi", null);
    try {
      renderWithLocale(
        <Timeline
          document={FIXTURE_DOCUMENT}
          obligations={FIXTURE_RESULT.brief.obligations}
          today="2026-09-13"
        />,
      );
      expect(screen.getByText(/20 सितंबर 2026/)).toBeInTheDocument();
    } finally {
      resetLocaleStore();
    }
  });

  it("describes overdue and same-day deadlines", () => {
    renderWithLocale(
      <Timeline
        document={FIXTURE_DOCUMENT}
        obligations={[
          {
            party: "A",
            action: "Late",
            clauseId: "c1",
            deadline: { kind: "absolute", date: "2026-09-10" },
          },
          {
            party: "B",
            action: "Now",
            clauseId: "c1",
            deadline: { kind: "absolute", date: "2026-09-13" },
          },
        ]}
        today="2026-09-13"
      />,
    );
    expect(screen.getByText(/3 days overdue/)).toBeInTheDocument();
    expect(screen.getByText(/Due today/)).toBeInTheDocument();
    expect(screen.queryByRole("group")).toBeNull();
  });
});
