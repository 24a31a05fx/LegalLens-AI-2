import type { UIMessageChunk } from "ai";
import type { Locale } from "@/lib/constants";
import { REFUSAL, UNGROUNDED_REPLY, looksGrounded } from "@/lib/qa/guard";

/** A complete assistant turn carrying one fixed text, in the chat's own stream format. */
export function textTurn(text: string): ReadableStream<UIMessageChunk> {
  const id = "guard";
  const chunks: UIMessageChunk[] = [
    { type: "start" },
    { type: "text-start", id },
    { type: "text-delta", id, delta: text },
    { type: "text-end", id },
    { type: "finish" },
  ];
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

/** The reply given instead of an answer when a question fails a guard. */
export function refusalStream(locale: Locale): ReadableStream<UIMessageChunk> {
  return textTurn(REFUSAL[locale]);
}

/** The reply given when an answer fails grounding. */
export function ungroundedStream(locale: Locale): ReadableStream<UIMessageChunk> {
  return textTurn(UNGROUNDED_REPLY[locale]);
}

/** Default maximum bytes to buffer before rejecting an unverified response to prevent unbounded memory consumption. */
export const MAX_GROUNDING_BUFFER_BYTES = 8192;

export interface GroundingCheckOptions {
  maxBufferBytes?: number;
}

function makeRefusalChunks(locale: Locale): UIMessageChunk[] {
  return [
    { type: "start" },
    { type: "text-start", id: "grounding-refusal" },
    { type: "text-delta", id: "grounding-refusal", delta: UNGROUNDED_REPLY[locale] },
    { type: "text-end", id: "grounding-refusal" },
    { type: "finish" },
  ];
}

function enqueueAll(
  controller: ReadableStreamDefaultController<UIMessageChunk>,
  chunks: UIMessageChunk[],
): void {
  for (const chunk of chunks) controller.enqueue(chunk);
}

interface BoundedState {
  text: string;
  bytes: number;
}

function trackDeltaLimit(delta: string, state: BoundedState, maxBytes: number): boolean {
  state.text += delta;
  state.bytes += new TextEncoder().encode(delta).byteLength;
  return state.bytes > maxBytes;
}

interface StreamCapture {
  bufferedChunks: UIMessageChunk[];
  accumulatedText: string;
  bufferExceeded: boolean;
  errorChunkSeen: boolean;
  streamError: unknown;
}

async function captureStreamBounded(
  reader: ReadableStreamDefaultReader<UIMessageChunk>,
  maxBytes: number,
): Promise<StreamCapture> {
  const bufferedChunks: UIMessageChunk[] = [];
  const state: BoundedState = { text: "", bytes: 0 };
  let bufferExceeded = false;
  let errorChunkSeen = false;
  let streamError: unknown = null;

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;

      if (value.type === "error") {
        errorChunkSeen = true;
        bufferedChunks.push(value);
        break;
      }

      if (
        value.type === "text-delta" &&
        typeof value.delta === "string" &&
        trackDeltaLimit(value.delta, state, maxBytes)
      ) {
        bufferExceeded = true;
        await reader.cancel("Grounding buffer exceeded");
        break;
      }

      bufferedChunks.push(value);
    }
  } catch (err) {
    streamError = err;
  }

  return {
    bufferedChunks,
    accumulatedText: state.text,
    bufferExceeded,
    errorChunkSeen,
    streamError,
  };
}

/**
 * Monitors the generated answer stream with bounded memory buffering.
 *
 * If the answer fails grounding (lacks valid document citations and is not an
 * explicit "not covered" response) or exceeds the maximum grounding buffer, the
 * model's unverified response is suppressed and cancelled, and a localized refusal
 * is presented instead. Grounded answers are forwarded untouched.
 */
export function withGroundingCheck(
  stream: ReadableStream<UIMessageChunk>,
  locale: Locale,
  validClauseIds?: ReadonlySet<string> | Iterable<string>,
  options?: GroundingCheckOptions,
): ReadableStream<UIMessageChunk> {
  const maxBytes = options?.maxBufferBytes ?? MAX_GROUNDING_BUFFER_BYTES;
  let activeReader!: ReadableStreamDefaultReader<UIMessageChunk>;

  return new ReadableStream<UIMessageChunk>({
    async start(controller) {
      activeReader = stream.getReader();
      const res = await captureStreamBounded(activeReader, maxBytes);

      if (res.streamError) {
        controller.error(res.streamError);
        return;
      }
      if (res.errorChunkSeen) {
        enqueueAll(controller, res.bufferedChunks);
        controller.close();
        return;
      }
      if (res.bufferExceeded || !looksGrounded(res.accumulatedText, locale, validClauseIds)) {
        enqueueAll(controller, makeRefusalChunks(locale));
        controller.close();
        return;
      }
      enqueueAll(controller, res.bufferedChunks);
      controller.close();
    },
    async cancel(reason) {
      await activeReader.cancel(reason);
    },
  });
}
