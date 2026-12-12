import { describe, expect, it, vi } from "vitest";
import { DEFAULT_DISPLAY_SETTINGS } from "~/features/subtitles/types";
import {
  type BroadcastChannelLike,
  BroadcastChannelTransport,
  DEFAULT_SUBTITLE_CHANNEL,
  type SubtitleTransportMessage,
  isSubtitleTransportMessage,
} from "./transport";

function createCleanInMemoryBus() {
  const endpoints = new Map<
    BroadcastChannelLike,
    { name: string; listeners: Set<(event: MessageEvent) => void> }
  >();

  return (name: string): BroadcastChannelLike => {
    const listeners = new Set<(event: MessageEvent) => void>();
    const channel: BroadcastChannelLike = {
      postMessage(data: unknown) {
        for (const [peer, entry] of endpoints.entries()) {
          if (peer === channel || entry.name !== name) continue;
          for (const listener of entry.listeners) {
            listener({ data } as MessageEvent);
          }
        }
      },
      addEventListener(_type, listener) {
        listeners.add(listener);
      },
      removeEventListener(_type, listener) {
        listeners.delete(listener);
      },
      close() {
        listeners.clear();
        endpoints.delete(channel);
      },
    };
    endpoints.set(channel, { name, listeners });
    return channel;
  };
}

describe("BroadcastChannelTransport", () => {
  it("T-11: delivers valid messages across controller and display instances", () => {
    const factory = createCleanInMemoryBus();
    const controller = new BroadcastChannelTransport(DEFAULT_SUBTITLE_CHANNEL, factory);
    const display = new BroadcastChannelTransport(DEFAULT_SUBTITLE_CHANNEL, factory);

    const receivedByDisplay: SubtitleTransportMessage[] = [];
    const receivedByController: SubtitleTransportMessage[] = [];

    const unsubDisplay = display.subscribe((msg) => receivedByDisplay.push(msg));
    const unsubController = controller.subscribe((msg) => receivedByController.push(msg));

    display.publish({ type: "sync-request" });
    expect(receivedByController).toEqual([{ type: "sync-request" }]);

    const snapshot: SubtitleTransportMessage = {
      type: "state-snapshot",
      state: {
        entries: [
          {
            id: "sub-1",
            timestamp: 100,
            sourceText: "Hello",
            translatedText: "こんにちは",
            targetLanguageCode: "ja",
            isFinal: true,
          },
        ],
        settings: DEFAULT_DISPLAY_SETTINGS,
        targetLanguageCode: "ja",
        isRunning: true,
      },
    };
    controller.publish(snapshot);
    controller.publish({
      type: "display-settings",
      settings: { ...DEFAULT_DISPLAY_SETTINGS, fontSizePx: 48 },
    });

    expect(receivedByDisplay).toHaveLength(2);
    expect(receivedByDisplay[0]).toEqual(snapshot);
    expect(receivedByDisplay[1]).toEqual({
      type: "display-settings",
      settings: { ...DEFAULT_DISPLAY_SETTINGS, fontSizePx: 48 },
    });

    unsubDisplay();
    unsubController();
    controller.publish({ type: "clear" });
    expect(receivedByDisplay).toHaveLength(2);

    controller.close();
    display.close();
  });

  it("validates incoming payloads and ignores malformed messages", () => {
    const received = vi.fn();
    const captured: { listener?: (event: MessageEvent) => void } = {};
    const transport = new BroadcastChannelTransport(DEFAULT_SUBTITLE_CHANNEL, () => ({
      postMessage: vi.fn(),
      addEventListener: (_type, listener) => {
        captured.listener = listener;
      },
      removeEventListener: vi.fn(),
      close: vi.fn(),
    }));

    transport.subscribe(received);
    captured.listener?.({ data: null } as MessageEvent);
    captured.listener?.({ data: { type: "unknown-event" } } as MessageEvent);
    captured.listener?.({
      data: { type: "subtitle-sync", entries: [{ bad: true }] },
    } as MessageEvent);
    expect(received).not.toHaveBeenCalled();

    captured.listener?.({ data: { type: "clear" } } as MessageEvent);
    expect(received).toHaveBeenCalledWith({ type: "clear" });
    expect(isSubtitleTransportMessage({ type: "session-state", isRunning: true })).toBe(true);
    expect(isSubtitleTransportMessage({ type: "target-language", targetLanguageCode: 123 })).toBe(
      false,
    );
  });
});
