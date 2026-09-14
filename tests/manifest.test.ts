import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

describe("Web App Manifest", () => {
  it("provides valid PWA installability metadata", () => {
    const data = manifest();
    expect(data.name).toBe("LegalLens AI");
    expect(data.short_name).toBe("LegalLens");
    expect(data.start_url).toBe("/");
    expect(data.display).toBe("standalone");
    expect(data.background_color).toBe("#ffffff");
    expect(data.theme_color).toBe("#1e3a8a");
    expect(data.icons).toBeDefined();
    expect(data.icons?.[0]?.src).toBe("/icon.svg");
    expect(data.icons?.[0]?.type).toBe("image/svg+xml");
  });
});
