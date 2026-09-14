// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "vitest-axe";
import { describe, expect, it, vi } from "vitest";
import { Feedback } from "@/components/analyze/feedback";
import { renderWithLocale } from "@/tests/components/helpers";

describe("Feedback component", () => {
  it("renders feedback buttons with accessible labels and passes axe", async () => {
    const { container } = renderWithLocale(<Feedback />);
    expect(screen.getByRole("button", { name: "Helpful" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "This didn’t match the document." }),
    ).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("handles helpful feedback click and invokes callback", async () => {
    const onFeedback = vi.fn();
    renderWithLocale(<Feedback onFeedback={onFeedback} />);

    const helpfulButton = screen.getByRole("button", { name: "Helpful" });
    expect(helpfulButton).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(helpfulButton);

    expect(helpfulButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Thank you for your feedback.")).toBeInTheDocument();
    expect(onFeedback).toHaveBeenCalledWith("helpful");
  });

  it("handles unhelpful feedback click and invokes callback", async () => {
    const onFeedback = vi.fn();
    renderWithLocale(<Feedback onFeedback={onFeedback} />);

    const unhelpfulButton = screen.getByRole("button", {
      name: "This didn’t match the document.",
    });
    expect(unhelpfulButton).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(unhelpfulButton);

    expect(unhelpfulButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Thank you for your feedback.")).toBeInTheDocument();
    expect(onFeedback).toHaveBeenCalledWith("unhelpful");
  });

  it("works properly when onFeedback callback is not provided", async () => {
    renderWithLocale(<Feedback />);
    const helpfulButton = screen.getByRole("button", { name: "Helpful" });
    await userEvent.click(helpfulButton);
    expect(screen.getByText("Thank you for your feedback.")).toBeInTheDocument();
  });

  it("allows switching selection between helpful and unhelpful", async () => {
    const onFeedback = vi.fn();
    renderWithLocale(<Feedback onFeedback={onFeedback} />);

    const helpfulButton = screen.getByRole("button", { name: "Helpful" });
    const unhelpfulButton = screen.getByRole("button", {
      name: "This didn’t match the document.",
    });

    await userEvent.click(helpfulButton);
    expect(helpfulButton).toHaveAttribute("aria-pressed", "true");
    expect(unhelpfulButton).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(unhelpfulButton);
    expect(helpfulButton).toHaveAttribute("aria-pressed", "false");
    expect(unhelpfulButton).toHaveAttribute("aria-pressed", "true");
  });
});
