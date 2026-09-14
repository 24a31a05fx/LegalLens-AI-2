// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider, resetLocaleStore, writeLocale } from "@/components/locale-provider";
import { OfflineIndicator } from "@/components/offline-indicator";
import { renderWithLocale } from "@/tests/components/helpers";

describe("OfflineIndicator", () => {
  let onLineGetter: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    onLineGetter = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    resetLocaleStore();
    onLineGetter.mockRestore();
  });

  it("renders nothing when the browser is online", () => {
    const { container } = renderWithLocale(<OfflineIndicator />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("renders an accessible banner when offline and passes axe check", async () => {
    onLineGetter.mockReturnValue(false);
    const { container } = renderWithLocale(<OfflineIndicator />);

    const banner = screen.getByRole("status");
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveAttribute("aria-live", "polite");
    expect(banner).toHaveTextContent("You are currently offline");

    expect(await axe(container)).toHaveNoViolations();
  });

  it("responds to window offline and online events", () => {
    renderWithLocale(<OfflineIndicator />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    act(() => {
      onLineGetter.mockReturnValue(false);
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status")).toBeInTheDocument();

    act(() => {
      onLineGetter.mockReturnValue(true);
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("displays localized message in Hindi", () => {
    onLineGetter.mockReturnValue(false);
    renderWithLocale(<OfflineIndicator />);
    act(() => {
      writeLocale("hi", null);
    });
    expect(screen.getByRole("status")).toHaveTextContent("आप वर्तमान में ऑफ़लाइन हैं");
  });

  it("cleans up event listeners on unmount", () => {
    const removeEventListenerSpy = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderWithLocale(<OfflineIndicator />);
    unmount();
    expect(removeEventListenerSpy).toHaveBeenCalledWith("online", expect.any(Function));
    expect(removeEventListenerSpy).toHaveBeenCalledWith("offline", expect.any(Function));
    removeEventListenerSpy.mockRestore();
  });

  it("renders on the server without throwing", () => {
    const html = renderToString(
      <LocaleProvider>
        <OfflineIndicator />
      </LocaleProvider>,
    );
    expect(html).toBe("");
  });
});
