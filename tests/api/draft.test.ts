import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/draft/route";
import { aiRateLimiter, setServerDeps } from "@/lib/server/deps";
import { fakeDeps, jsonPost } from "@/tests/api/helpers";
import type { NegotiationDraftWire } from "@/lib/analysis/schemas";

const sampleWireDraft: NegotiationDraftWire = {
  clauseId: "c2",
  riskTitle: "Short notice period",
  proposedChange:
    "Dear Team, could we adjust the notice period to 30 days to align with standard industry practice?",
  explanation: "Gives both parties sufficient transition time.",
  clauseIds: ["c2"],
  disclaimer: "Draft to review — not legal advice or legal correspondence.",
};

afterEach(() => {
  setServerDeps(null);
  aiRateLimiter.reset();
});

describe("POST /api/draft", () => {
  it("rejects cross-site callers with 403", async () => {
    const response = await POST(
      jsonPost(
        "/api/draft",
        {
          clauseId: "c1",
          clauseText: "Sample clause",
          riskTitle: "Risk",
          riskExplanation: "Expl",
        },
        { "sec-fetch-site": "cross-site" },
      ),
    );
    expect(response.status).toBe(403);
  });

  it("rejects missing or invalid fields with 400", async () => {
    const response = await POST(
      jsonPost("/api/draft", {
        clauseId: "",
        clauseText: "text",
        riskTitle: "title",
      }),
    );
    expect(response.status).toBe(400);
  });

  it("generates a draft and returns 200 with verified draft", async () => {
    const generate = vi.fn<(...args: unknown[]) => Promise<{ output: NegotiationDraftWire }>>(() =>
      Promise.resolve({ output: sampleWireDraft }),
    );
    setServerDeps(fakeDeps(generate));

    const response = await POST(
      jsonPost("/api/draft", {
        clauseId: "c2",
        clauseText: "Either party may terminate on 3 days notice.",
        riskTitle: "Short notice period",
        riskExplanation: "3 days is unreasonably short for notice.",
        locale: "en",
        validClauseIds: ["c1", "c2"],
      }),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.clauseId).toBe("c2");
    expect(body.riskTitle).toBe("Short notice period");
    expect(body.proposedChange).toContain("30 days");
    expect(body.disclaimer).toBe("Draft to review — not legal advice or legal correspondence.");
  });

  it("handles rate limiting with 429 and Retry-After header", async () => {
    const prevProxy = process.env.TRUSTED_PROXY;
    process.env.TRUSTED_PROXY = "true";
    try {
      const generate = vi.fn<(...args: unknown[]) => Promise<{ output: NegotiationDraftWire }>>(
        () => Promise.resolve({ output: sampleWireDraft }),
      );
      setServerDeps(fakeDeps(generate));

      // Exhaust rate limit
      for (let i = 0; i < 30; i++) {
        aiRateLimiter.allow("9.9.9.9");
      }

      const response = await POST(
        jsonPost(
          "/api/draft",
          {
            clauseId: "c2",
            clauseText: "Sample text",
            riskTitle: "Short notice period",
            riskExplanation: "Notice too short",
          },
          { "x-forwarded-for": "9.9.9.9" },
        ),
      );

      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBeDefined();
    } finally {
      if (prevProxy === undefined) {
        delete process.env.TRUSTED_PROXY;
      } else {
        process.env.TRUSTED_PROXY = prevProxy;
      }
    }
  });

  it("returns 503 when model generation fails across all attempts", async () => {
    const generate = vi.fn(() => Promise.reject(new Error("unexpected crash")));
    setServerDeps(fakeDeps(generate));

    const response = await POST(
      jsonPost("/api/draft", {
        clauseId: "c2",
        clauseText: "Sample text",
        riskTitle: "Risk",
        riskExplanation: "Explanation",
      }),
    );

    expect(response.status).toBe(503);
  });
});
