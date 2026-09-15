import { describe, expect, it } from "vitest";
import type { UIMessageChunk } from "ai";
import { REFUSAL, UNGROUNDED_REPLY } from "@/lib/qa/guard";
import { refusalStream, textTurn, ungroundedStream, withGroundingCheck } from "@/lib/qa/refusal";

async function drain(stream: ReadableStream<UIMessageChunk>): Promise<UIMessageChunk[]> {
  const out: UIMessageChunk[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return out;
    out.push(value);
  }
}

function chunks(...items: UIMessageChunk[]): ReadableStream<UIMessageChunk> {
  return new ReadableStream({
    start(controller) {
      for (const item of items) controller.enqueue(item);
      controller.close();
    },
  });
}

describe("refusalStream and textTurn", () => {
  it("is one complete assistant turn with the refusal text", async () => {
    const out = await drain(refusalStream("hi"));
    expect(out.map((chunk) => chunk.type)).toEqual([
      "start",
      "text-start",
      "text-delta",
      "text-end",
      "finish",
    ]);
    expect(out[2]).toMatchObject({ delta: REFUSAL.hi });
    expect((await drain(textTurn("x")))[2]).toMatchObject({ delta: "x" });
  });
});

describe("withGroundingCheck", () => {
  const validIds = new Set(["c1", "c2", "c3"]);

  it("passes a validly cited answer through untouched", async () => {
    const answer: UIMessageChunk[] = [
      { type: "start" },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "See clause [c2]." },
      { type: "text-end", id: "t" },
      { type: "finish" },
    ];
    expect(await drain(withGroundingCheck(chunks(...answer), "en", validIds))).toEqual(answer);
  });

  it("suppresses ungrounded answers and emits localized ungrounded refusal without leaking model text", async () => {
    const out = await drain(
      withGroundingCheck(
        chunks(
          { type: "start" },
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: "Paris is " },
          { type: "text-delta", id: "t", delta: "the capital." },
          { type: "text-end", id: "t" },
          { type: "finish" },
        ),
        "en",
        validIds,
      ),
    );
    const deltas = out.filter((chunk) => chunk.type === "text-delta").map((chunk) => chunk.delta);
    // Original model text must NOT be exposed
    expect(deltas.join("")).not.toContain("Paris");
    expect(deltas.join("")).toBe(UNGROUNDED_REPLY.en);
    expect(out.at(-1)).toEqual({ type: "finish" });
    // Refusal must be emitted exactly once
    expect(out.filter((chunk) => chunk.type === "text-delta")).toHaveLength(1);
  });

  it("suppresses answers containing nonexistent citations [c999]", async () => {
    const out = await drain(
      withGroundingCheck(
        chunks(
          { type: "start" },
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: "According to [c999], you can leave early." },
          { type: "text-end", id: "t" },
          { type: "finish" },
        ),
        "en",
        validIds,
      ),
    );
    const text = out
      .filter((chunk) => chunk.type === "text-delta")
      .map((c) => c.delta)
      .join("");
    expect(text).not.toContain("c999");
    expect(text).not.toContain("leave early");
    expect(text).toBe(UNGROUNDED_REPLY.en);
  });

  it("preserves explicitly 'not covered' responses", async () => {
    const notCovered: UIMessageChunk[] = [
      { type: "start" },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "The document does not cover parking fees." },
      { type: "text-end", id: "t" },
      { type: "finish" },
    ];
    expect(await drain(withGroundingCheck(chunks(...notCovered), "en", validIds))).toEqual(
      notCovered,
    );
  });

  it("preserves model stream error chunks without emitting ungrounded refusal", async () => {
    const errorStream: UIMessageChunk[] = [
      { type: "start" },
      { type: "error", errorText: "ai_unavailable" },
    ];
    const out = await drain(withGroundingCheck(chunks(...errorStream), "en", validIds));
    expect(out).toEqual(errorStream);
  });

  it("propagates stream-level read errors", async () => {
    const failingStream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: "start" });
        controller.error(new Error("network failure"));
      },
    });
    await expect(drain(withGroundingCheck(failingStream, "en", validIds))).rejects.toThrow(
      "network failure",
    );
  });

  it("handles responses exactly at the grounding buffer limit", async () => {
    const citation = " [c1]";
    const padding = "A".repeat(50 - citation.length);
    const text = `${padding}${citation}`;
    const encoder = new TextEncoder();
    const byteLimit = encoder.encode(text).byteLength;

    const answer: UIMessageChunk[] = [
      { type: "start" },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: text },
      { type: "text-end", id: "t" },
      { type: "finish" },
    ];

    const out = await drain(
      withGroundingCheck(chunks(...answer), "en", validIds, { maxBufferBytes: byteLimit }),
    );
    expect(out).toEqual(answer);
  });

  it("cancels upstream reader and emits ungrounded refusal when buffer limit is exceeded", async () => {
    let cancelledWith: unknown = null;
    const stream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: "start" });
        controller.enqueue({ type: "text-start", id: "t" });
        controller.enqueue({ type: "text-delta", id: "t", delta: "Chunk one - 20 bytes." });
        controller.enqueue({
          type: "text-delta",
          id: "t",
          delta: "Chunk two - 20 bytes more [c1].",
        });
        controller.enqueue({ type: "text-end", id: "t" });
        controller.enqueue({ type: "finish" });
      },
      cancel(reason) {
        cancelledWith = reason;
      },
    });

    const out = await drain(withGroundingCheck(stream, "en", validIds, { maxBufferBytes: 25 }));

    expect(cancelledWith).toBe("Grounding buffer exceeded");
    const text = out
      .filter((chunk) => chunk.type === "text-delta")
      .map((c) => c.delta)
      .join("");
    expect(text).not.toContain("Chunk one");
    expect(text).toBe(UNGROUNDED_REPLY.en);
    expect(out.at(-1)).toEqual({ type: "finish" });
  });

  it("creates an ungrounded refusal stream directly", async () => {
    const out = await drain(ungroundedStream("en"));
    const text = out
      .filter((c) => c.type === "text-delta")
      .map((c) => c.delta)
      .join("");
    expect(text).toBe(UNGROUNDED_REPLY.en);
  });

  it("forwards cancellation to active upstream reader when downstream cancels", async () => {
    let cancelledReason: unknown = null;
    const upstream = new ReadableStream<UIMessageChunk>({
      start() {},
      cancel(reason) {
        cancelledReason = reason;
      },
    });
    const guarded = withGroundingCheck(upstream, "en", validIds);
    const reader = guarded.getReader();
    await reader.cancel("client disconnected");
    expect(cancelledReason).toBe("client disconnected");
  });
});
