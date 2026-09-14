// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RiskList } from "@/components/analyze/risk-list";
import * as api from "@/lib/client/api";
import type { NegotiationDraft, RiskWithStatute } from "@/lib/analysis/schemas";
import { FIXTURE_DOCUMENT, renderWithLocale } from "@/tests/components/helpers";

const sampleRisk: RiskWithStatute = {
  clauseId: "c1",
  severity: "high",
  title: "Unilateral rent increase",
  explanation: "The owner can increase rent without limit or notice.",
  statute: {
    act: "Karnataka Rent Act, 1999",
    title: "Section 8 - Standard rent",
    snippet: "Rent shall not be increased beyond standard rent.",
    url: "https://indiacode.nic.in/handle/123456789/section8",
  },
  statuteQuery: "rent increase limits",
};

const sampleRiskNoStatute: RiskWithStatute = {
  clauseId: "c2",
  severity: "medium",
  title: "Vague maintenance charges",
  explanation: "Maintenance charges are not specified with a cap.",
  statute: null,
  statuteQuery: "maintenance charge limits",
};

const sampleDraft: NegotiationDraft = {
  clauseId: "c1",
  riskTitle: "Unilateral rent increase",
  proposedChange:
    "Dear Owner, with respect to Clause 1, I propose that rent revisions be capped at a mutual 5% annually with 60 days advance notice.",
  explanation: "Provides predictability and a reasonable notice window for both parties.",
  clauseIds: ["c1"],
  disclaimer: "Draft to review — not legal advice or legal correspondence.",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("RiskList with negotiation drafting", () => {
  it("renders risks, statute references, and passes axe accessibility check", async () => {
    const { container } = renderWithLocale(
      <RiskList
        document={FIXTURE_DOCUMENT}
        risks={[sampleRisk, sampleRiskNoStatute]}
        state="Karnataka"
      />,
    );

    expect(screen.getByText("Unilateral rent increase")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
    expect(screen.getByText(/Karnataka Rent Act, 1999/)).toBeInTheDocument();
    expect(screen.getByText(/no matching provision for Karnataka/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("handles empty statute when state is null", () => {
    renderWithLocale(
      <RiskList document={FIXTURE_DOCUMENT} risks={[sampleRiskNoStatute]} state={null} />,
    );
    expect(screen.getByText(/no matching provision came up/)).toBeInTheDocument();
  });

  it("generates a counter-proposal, displays it, copies to clipboard, and closes", async () => {
    const fetchDraftSpy = vi.spyOn(api, "fetchDraft").mockResolvedValue(sampleDraft);
    const writeTextSpy = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText: writeTextSpy } });

    renderWithLocale(
      <RiskList document={FIXTURE_DOCUMENT} risks={[sampleRisk]} state="Karnataka" />,
    );

    const draftBtn = screen.getByRole("button", { name: "Draft counter-proposal" });
    expect(draftBtn).toBeInTheDocument();

    await userEvent.click(draftBtn);
    expect(fetchDraftSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        clauseId: "c1",
        riskTitle: "Unilateral rent increase",
      }),
    );

    // Draft card appears
    expect(screen.getByText("Suggested counter-proposal")).toBeInTheDocument();
    expect(screen.getByText(sampleDraft.proposedChange)).toBeInTheDocument();
    expect(screen.getByText(/Provides predictability/)).toBeInTheDocument();
    expect(
      screen.getByText("Draft to review — not legal advice or legal correspondence."),
    ).toBeInTheDocument();

    // Copy draft
    const copyBtn = screen.getByRole("button", { name: "Copy draft" });
    await userEvent.click(copyBtn);
    expect(writeTextSpy).toHaveBeenCalledWith(sampleDraft.proposedChange);
    expect(screen.getByRole("button", { name: "Draft copied to clipboard" })).toBeInTheDocument();

    // Close draft
    const closeBtn = screen.getByRole("button", { name: "Close draft" });
    await userEvent.click(closeBtn);
    expect(screen.queryByText("Suggested counter-proposal")).toBeNull();
    expect(screen.getByRole("button", { name: "Draft counter-proposal" })).toBeInTheDocument();
  });

  it("handles clipboard failure gracefully when copying", async () => {
    vi.spyOn(api, "fetchDraft").mockResolvedValue(sampleDraft);
    const writeTextSpy = vi.fn(async () => {
      throw new Error("clipboard denied");
    });
    Object.assign(navigator, { clipboard: { writeText: writeTextSpy } });

    renderWithLocale(
      <RiskList document={FIXTURE_DOCUMENT} risks={[sampleRisk]} state="Karnataka" />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Draft counter-proposal" }));
    const copyBtn = screen.getByRole("button", { name: "Copy draft" });
    await userEvent.click(copyBtn);
    expect(writeTextSpy).toHaveBeenCalled();
  });

  it("shows an error message when draft generation fails", async () => {
    vi.spyOn(api, "fetchDraft").mockRejectedValue(new Error("network failure"));

    renderWithLocale(
      <RiskList document={FIXTURE_DOCUMENT} risks={[sampleRisk]} state="Karnataka" />,
    );

    const draftBtn = screen.getByRole("button", { name: "Draft counter-proposal" });
    await userEvent.click(draftBtn);

    expect(screen.getByText("Could not generate draft. Please try again.")).toBeInTheDocument();
  });

  it("defaults clauseText to empty string when risk clause is not in document clauses", async () => {
    const fetchDraftSpy = vi.spyOn(api, "fetchDraft").mockResolvedValue(sampleDraft);
    const orphanedRisk: RiskWithStatute = {
      ...sampleRisk,
      clauseId: "c999",
    };

    renderWithLocale(
      <RiskList document={FIXTURE_DOCUMENT} risks={[orphanedRisk]} state="Karnataka" />,
    );

    const draftBtn = screen.getByRole("button", { name: "Draft counter-proposal" });
    await userEvent.click(draftBtn);

    expect(fetchDraftSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        clauseId: "c999",
        clauseText: "",
      }),
    );
  });
});
