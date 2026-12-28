import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_DRAINED_BYTES, drainUnreadBody } from "./unread-body.server";

function streamedRequest(source: UnderlyingDefaultSource<Uint8Array>): Request {
  return new Request("https://accounts.example/api", {
    method: "POST",
    body: new ReadableStream(source, { highWaterMark: 0 }),
    duplex: "half",
  } as RequestInit);
}

function chunkedRequest(chunkBytes: number, chunks: number) {
  const observed = { sent: 0, closed: false, cancelled: false };
  const request = streamedRequest({
    pull(controller) {
      if (observed.sent === chunks) {
        observed.closed = true;
        controller.close();
        return;
      }
      observed.sent += 1;
      controller.enqueue(new Uint8Array(chunkBytes));
    },
    cancel() {
      observed.cancelled = true;
    },
  });
  return { request, observed };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("drainUnreadBody", () => {
  it("reads an unread body to its end", async () => {
    const { request, observed } = chunkedRequest(1000, 3);
    await drainUnreadBody(request);
    expect(observed).toEqual({ sent: 3, closed: true, cancelled: false });
  });

  it("reads a body of exactly the limit to its end", async () => {
    const { request, observed } = chunkedRequest(MAX_DRAINED_BYTES / 4, 4);
    await drainUnreadBody(request);
    expect(observed).toEqual({ sent: 4, closed: true, cancelled: false });
  });

  it("stops reading and cancels a body over the limit", async () => {
    const { request, observed } = chunkedRequest(MAX_DRAINED_BYTES / 4, 100);
    await drainUnreadBody(request);
    expect(observed).toEqual({ sent: 5, closed: false, cancelled: true });
  });

  it("leaves requests without a body, or with a consumed or locked one, alone", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const consumed = new Request("https://accounts.example/api", { method: "POST", body: "a" });
    await consumed.text();
    const { request: locked, observed } = chunkedRequest(1000, 3);
    locked.body?.getReader();

    await drainUnreadBody(new Request("https://accounts.example/api"));
    await drainUnreadBody(consumed);
    await drainUnreadBody(locked);

    expect(observed.sent).toBe(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it("does not fail the response when the client aborts the upload", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failure = new Error("client went away");
    const request = streamedRequest({
      pull(controller) {
        controller.error(failure);
      },
    });
    await expect(drainUnreadBody(request)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith("Draining the unread request body failed", failure);
  });
});
