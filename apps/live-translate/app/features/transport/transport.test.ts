import { describe, expect, it, vi } from "vitest";
import { DEFAULT_DISPLAY_SETTINGS } from "~/features/subtitles/types";
import {
  type BroadcastChannelLike,
  BroadcastChannelTransport,
  DEFAULT_SUBTITLE_CHANNEL,
  type SubtitleSyncState,
  type SubtitleTransportMessage,
  isSubtitleTransportMessage,
  sanitizeBidirectionalForShare,
  sanitizeSyncStateForShare,
  trimSyncStateToByteBudget,
  upsertSubtitleEntry,
  utf8ByteLength,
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
    expect(
      isSubtitleTransportMessage({
        type: "subtitle-upsert",
        entry: {
          id: "sub-1",
          timestamp: 100,
          sourceText: "Hi",
          translatedText: "やあ",
          targetLanguageCode: "ja",
          isFinal: false,
        },
      }),
    ).toBe(true);
  });

  it("strips operator inputRouting and deviceId from shared payloads", () => {
    const dirtyBidirectional = {
      mode: "bidirectional" as const,
      languageA: "ja",
      languageB: "en",
      autoPauseOppositeDirection: true,
      inputRouting: "split" as const,
      inputToA: { source: "mic" as const, deviceId: "hardware-mic-secret-a" },
      inputToB: { source: "tab" as const, deviceId: "hardware-mic-secret-b" },
    };

    const sanitizedConfig = sanitizeBidirectionalForShare(dirtyBidirectional);
    expect(sanitizedConfig).toEqual({
      mode: "bidirectional",
      languageA: "ja",
      languageB: "en",
      autoPauseOppositeDirection: true,
    });
    expect("inputRouting" in sanitizedConfig).toBe(false);
    expect("inputToA" in sanitizedConfig).toBe(false);
    expect("inputToB" in sanitizedConfig).toBe(false);

    const dirtyState: SubtitleSyncState = {
      entries: [],
      settings: DEFAULT_DISPLAY_SETTINGS,
      targetLanguageCode: "ja",
      isRunning: true,
      bidirectional: dirtyBidirectional,
    };
    const sanitizedState = sanitizeSyncStateForShare(dirtyState);
    expect(sanitizedState.bidirectional).toEqual({
      mode: "bidirectional",
      languageA: "ja",
      languageB: "en",
      autoPauseOppositeDirection: true,
    });
    expect(JSON.stringify(sanitizedState)).not.toContain("hardware-mic-secret");
  });

  it("upserts subtitle entries by id within cap and trims oversized snapshots to byte budget", () => {
    let entries = upsertSubtitleEntry(
      [],
      {
        id: "sub-1",
        timestamp: 100,
        sourceText: "Hello",
        translatedText: "こ",
        targetLanguageCode: "ja",
        isFinal: false,
      },
      2,
    );
    entries = upsertSubtitleEntry(
      entries,
      {
        id: "sub-1",
        timestamp: 100,
        sourceText: "Hello",
        translatedText: "こんにちは",
        targetLanguageCode: "ja",
        isFinal: true,
      },
      2,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.translatedText).toBe("こんにちは");

    entries = upsertSubtitleEntry(
      entries,
      {
        id: "sub-2",
        timestamp: 200,
        sourceText: "Two",
        translatedText: "2",
        targetLanguageCode: "ja",
        isFinal: true,
      },
      2,
    );
    entries = upsertSubtitleEntry(
      entries,
      {
        id: "sub-3",
        timestamp: 300,
        sourceText: "Three",
        translatedText: "3",
        targetLanguageCode: "ja",
        isFinal: true,
      },
      2,
    );
    expect(entries.map((item) => item.id)).toEqual(["sub-2", "sub-3"]);

    const longEntries = Array.from({ length: 120 }, (_, index) => ({
      id: `sub-${index + 1}`,
      timestamp: 1000 + index,
      sourceText: "A".repeat(400),
      translatedText: "あ".repeat(200),
      targetLanguageCode: "ja",
      isFinal: true,
    }));
    const trimmed = trimSyncStateToByteBudget(
      {
        entries: longEntries,
        settings: DEFAULT_DISPLAY_SETTINGS,
        targetLanguageCode: "ja",
        isRunning: true,
      },
      16 * 1024,
    );
    expect(trimmed.entries.length).toBeGreaterThan(0);
    expect(trimmed.entries.length).toBeLessThan(120);
    expect(
      utf8ByteLength(JSON.stringify({ type: "state-snapshot", state: trimmed })),
    ).toBeLessThanOrEqual(16 * 1024);
  });
});
