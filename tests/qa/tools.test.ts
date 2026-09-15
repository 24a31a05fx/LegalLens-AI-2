import { describe, expect, it, vi } from "vitest";
import { statuteTools } from "@/lib/qa/tools";
import type { IndiaCodeClient, StatuteHit } from "@/lib/statute/indiacode";

describe("statuteTools", () => {
  const sampleHit: StatuteHit = {
    ref: "central/act-1",
    title: "Section 10 - Tenant rights",
    act: "Model Tenancy Act, 2021",
    snippet: "Landlord must return deposit within thirty days.",
    url: "https://www.indiacode.nic.in/handle/123456789/1",
  };

  it("returns statutory details when relevant hit is found", async () => {
    const client: IndiaCodeClient = {
      search: vi.fn(async () => [sampleHit]),
      getSection: vi.fn(),
    };
    const tools = statuteTools(client, "Delhi");
    const result = await tools.lookupStatute.execute({ query: "tenant rights" }, {} as never);
    expect(result).toEqual({
      found: true,
      act: "Model Tenancy Act, 2021",
      section: "Section 10 - Tenant rights",
      excerpt: "Landlord must return deposit within thirty days.",
      url: "https://www.indiacode.nic.in/handle/123456789/1",
    });
  });

  it("returns found: false when no hits match jurisdiction", async () => {
    const client: IndiaCodeClient = {
      search: vi.fn(async () => []),
      getSection: vi.fn(),
    };
    const tools = statuteTools(client, "Delhi");
    const result = await tools.lookupStatute.execute({ query: "unknown term" }, {} as never);
    expect(result).toEqual({ found: false });
  });

  it("returns found: false when search throws an error", async () => {
    const client: IndiaCodeClient = {
      search: vi.fn(async () => {
        throw new Error("IndiaCode service down");
      }),
      getSection: vi.fn(),
    };
    const tools = statuteTools(client, "Delhi");
    const result = await tools.lookupStatute.execute({ query: "broken search" }, {} as never);
    expect(result).toEqual({ found: false });
  });
});
