// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "vitest-axe";
import { describe, expect, it, vi } from "vitest";
import { AtAGlance } from "@/components/analyze/at-a-glance";
import { BriefHeader } from "@/components/analyze/brief-header";
import { Checklist } from "@/components/analyze/checklist";
import { Hero } from "@/components/analyze/hero";
import { ResultNav } from "@/components/analyze/result-nav";
import { ResultSkeleton } from "@/components/analyze/skeleton";
import { presentSections } from "@/components/analyze/analysis-view";
import { FIXTURE_RESULT, renderWithLocale } from "@/tests/components/helpers";

describe("Checklist", () => {
  it("lets the reader tick items off and keeps count", async () => {
    const { container } = renderWithLocale(
      <Checklist id="checklist" title="What to gather" items={["Signed copy", "Receipt"]} />,
    );
    expect(screen.getByText("2 of 2 still to gather")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Signed copy" }));
    expect(screen.getByText("1 of 2 still to gather")).toBeInTheDocument();
    expect(screen.getByText("Signed copy")).toHaveClass("line-through");
    await userEvent.click(screen.getByRole("checkbox", { name: "Signed copy" }));
    expect(screen.getByText("2 of 2 still to gather")).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("renders nothing without items", () => {
    const { container } = renderWithLocale(<Checklist id="x" title="Empty" items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("AtAGlance and presentSections", () => {
  it("counts risks by severity and the other headline numbers", () => {
    renderWithLocale(<AtAGlance result={FIXTURE_RESULT} />);
    const list = screen.getByRole("list", { name: "At a glance" });
    expect(within(list).getByText("High risks: 1")).toBeInTheDocument();
    expect(within(list).getByText("Medium risks: 1")).toBeInTheDocument();
    expect(within(list).queryByText(/Low risks/)).not.toBeInTheDocument();
    expect(within(list).getByText(/^Obligations: \d+$/)).toBeInTheDocument();
    expect(within(list).getByText(/^Questions for a lawyer: \d+$/)).toBeInTheDocument();
  });

  it("shows a low-severity chip when that is all there is", () => {
    const risks = FIXTURE_RESULT.brief.risks.map((risk) => ({ ...risk, severity: "low" as const }));
    renderWithLocale(
      <AtAGlance result={{ ...FIXTURE_RESULT, brief: { ...FIXTURE_RESULT.brief, risks } }} />,
    );
    expect(screen.getByText("Low risks: 2")).toBeInTheDocument();
  });

  it("lists only the sections the brief has content for", () => {
    const ids = presentSections(FIXTURE_RESULT.brief).map((section) => section.id);
    expect(ids).toContain("risks");
    expect(ids).toContain("checklist");
    const empty = presentSections({
      ...FIXTURE_RESULT.brief,
      keyTerms: [],
      obligations: [],
      risks: [],
      inconsistencies: [],
      nextSteps: [],
      questionsForLawyer: [],
      checklist: [],
    }).map((section) => section.id);
    expect(empty).toEqual(["summary", "legal-aid", "ask", "clauses"]);
  });
});

describe("BriefHeader", () => {
  it("prints the brief on request", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    renderWithLocale(
      <BriefHeader result={FIXTURE_RESULT} jurisdiction={{ state: null, basis: "none" }} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Save as PDF" }));
    expect(print).toHaveBeenCalled();
  });

  it("says when the state came from the user's location", () => {
    renderWithLocale(
      <BriefHeader result={FIXTURE_RESULT} jurisdiction={{ state: "Goa", basis: "location" }} />,
    );
    expect(screen.getByText("Goa, from your location")).toBeInTheDocument();
  });

  it("copies formatted text to clipboard on button click", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    renderWithLocale(
      <BriefHeader result={FIXTURE_RESULT} jurisdiction={{ state: null, basis: "none" }} />,
    );
    const copyButton = screen.getByRole("button", { name: "Copy as text" });
    await userEvent.click(copyButton);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("LEGAL DOCUMENT SUMMARY"));
    expect(screen.getByRole("button", { name: "Copied to clipboard" })).toBeInTheDocument();
  });

  it("gracefully handles clipboard write failure", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("Permission denied"));
    Object.assign(navigator, { clipboard: { writeText } });

    renderWithLocale(
      <BriefHeader result={FIXTURE_RESULT} jurisdiction={{ state: null, basis: "none" }} />,
    );
    const copyButton = screen.getByRole("button", { name: "Copy as text" });
    await userEvent.click(copyButton);

    expect(writeText).toHaveBeenCalledTimes(1);
    // Button stays as "Copy as text" on error
    expect(screen.getByRole("button", { name: "Copy as text" })).toBeInTheDocument();
  });

  it("reverts copied status after reset delay", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    renderWithLocale(
      <BriefHeader
        result={FIXTURE_RESULT}
        jurisdiction={{ state: null, basis: "none" }}
        resetDelayMs={50}
      />,
    );
    const copyButton = screen.getByRole("button", { name: "Copy as text" });
    await userEvent.click(copyButton);

    expect(screen.getByRole("button", { name: "Copied to clipboard" })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Copy as text" })).toBeInTheDocument();
    });
  });
});

describe("Hero, ResultNav and skeleton", () => {
  it("render the page title, section links and hidden placeholders", async () => {
    const { container } = renderWithLocale(
      <>
        <Hero />
        <ResultNav sections={[{ id: "risks", key: "sectionRisks" }]} />
        <ResultSkeleton />
      </>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Understand any legal document",
    );
    expect(
      within(screen.getByRole("navigation", { name: "On this page" })).getByRole("link", {
        name: "Things to watch",
      }),
    ).toHaveAttribute("href", "#risks");
    expect(container.querySelector(".skeleton")).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
