import {
  type AudienceDisplaySettings,
  type BidirectionalSettings,
  type DisplaySettings,
  MAX_SUBTITLE_ENTRIES,
  type SubtitleEntry,
} from "~/features/subtitles/types";
import type { ConnectionStatus } from "~/features/translation/client";
import type { ActiveTranslationDirection } from "~/features/translation/dual-session";

export interface SubtitleSyncState {
  entries: SubtitleEntry[];
  settings: DisplaySettings;
  targetLanguageCode: string;
  isRunning: boolean;
  connectionStatus?: ConnectionStatus;
  bidirectional?: BidirectionalSettings;
  audienceDisplay?: AudienceDisplaySettings;
  activeDirection?: ActiveTranslationDirection;
}

export type SubtitleTransportMessage =
  | { type: "subtitle-sync"; entries: SubtitleEntry[] }
  | { type: "subtitle-upsert"; entry: SubtitleEntry }
  | { type: "display-settings"; settings: DisplaySettings }
  | { type: "target-language"; targetLanguageCode: string }
  | { type: "session-state"; isRunning: boolean; connectionStatus?: ConnectionStatus }
  | {
      type: "translation-config";
      bidirectional: BidirectionalSettings;
      audienceDisplay: AudienceDisplaySettings;
    }
  | { type: "active-direction"; direction: ActiveTranslationDirection }
  | { type: "state-snapshot"; state: SubtitleSyncState }
  | { type: "sync-request" }
  | { type: "clear" };

export interface SubtitleTransport {
  publish: (message: SubtitleTransportMessage) => void;
  subscribe: (listener: (message: SubtitleTransportMessage) => void) => () => void;
  close: () => void;
}

export interface BroadcastChannelLike {
  postMessage: (message: unknown) => void;
  close: () => void;
  addEventListener: (type: "message", listener: (event: MessageEvent) => void) => void;
  removeEventListener: (type: "message", listener: (event: MessageEvent) => void) => void;
}

export const DEFAULT_SUBTITLE_CHANNEL = "gdg-live-translate:subtitles";

const VALID_CONNECTION_STATUSES = new Set<ConnectionStatus>([
  "idle",
  "connecting",
  "connected",
  "reconnecting",
  "paused",
  "error",
]);

const VALID_DIRECTIONS = new Set<ActiveTranslationDirection>(["both", "toA", "toB"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isDisplaySettings(value: unknown): value is DisplaySettings {
  if (!isRecord(value)) return false;
  return (
    typeof value.filterMode === "string" &&
    typeof value.layoutMode === "string" &&
    typeof value.fontSizePx === "number" &&
    typeof value.autoScroll === "boolean"
  );
}

function isBidirectionalSettings(value: unknown): value is BidirectionalSettings {
  if (!isRecord(value)) return false;
  return (
    (value.mode === "one-way" || value.mode === "bidirectional") &&
    typeof value.languageA === "string" &&
    typeof value.languageB === "string" &&
    typeof value.autoPauseOppositeDirection === "boolean"
  );
}

function isAudienceDisplaySettings(value: unknown): value is AudienceDisplaySettings {
  if (!isRecord(value)) return false;
  return (
    typeof value.projectorView === "string" &&
    typeof value.attendeeDefaultView === "string" &&
    typeof value.speakerDefaultView === "string"
  );
}

function isSubtitleEntry(value: unknown): value is SubtitleEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.timestamp === "number" &&
    typeof value.sourceText === "string" &&
    typeof value.translatedText === "string" &&
    (value.sourceLanguageCode === undefined || typeof value.sourceLanguageCode === "string") &&
    typeof value.targetLanguageCode === "string" &&
    typeof value.isFinal === "boolean"
  );
}

export function isSubtitleSyncState(value: unknown): value is SubtitleSyncState {
  if (!isRecord(value)) return false;
  return (
    Array.isArray(value.entries) &&
    value.entries.every(isSubtitleEntry) &&
    isDisplaySettings(value.settings) &&
    typeof value.targetLanguageCode === "string" &&
    typeof value.isRunning === "boolean" &&
    (value.connectionStatus === undefined ||
      VALID_CONNECTION_STATUSES.has(value.connectionStatus as ConnectionStatus)) &&
    (value.bidirectional === undefined || isBidirectionalSettings(value.bidirectional)) &&
    (value.audienceDisplay === undefined || isAudienceDisplaySettings(value.audienceDisplay)) &&
    (value.activeDirection === undefined ||
      VALID_DIRECTIONS.has(value.activeDirection as ActiveTranslationDirection))
  );
}

export function isSubtitleTransportMessage(value: unknown): value is SubtitleTransportMessage {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  switch (value.type) {
    case "subtitle-sync":
      return Array.isArray(value.entries) && value.entries.every(isSubtitleEntry);
    case "subtitle-upsert":
      return isSubtitleEntry(value.entry);
    case "display-settings":
      return isDisplaySettings(value.settings);
    case "target-language":
      return typeof value.targetLanguageCode === "string";
    case "session-state":
      return (
        typeof value.isRunning === "boolean" &&
        (value.connectionStatus === undefined ||
          VALID_CONNECTION_STATUSES.has(value.connectionStatus as ConnectionStatus))
      );
    case "translation-config":
      return (
        isBidirectionalSettings(value.bidirectional) &&
        isAudienceDisplaySettings(value.audienceDisplay)
      );
    case "active-direction":
      return VALID_DIRECTIONS.has(value.direction as ActiveTranslationDirection);
    case "state-snapshot":
      return isSubtitleSyncState(value.state);
    case "sync-request":
    case "clear":
      return true;
    default:
      return false;
  }
}

function defaultChannelFactory(channelName: string): BroadcastChannelLike | null {
  if (typeof BroadcastChannel === "undefined") return null;
  return new BroadcastChannel(channelName);
}

export class BroadcastChannelTransport implements SubtitleTransport {
  private readonly listeners = new Set<(message: SubtitleTransportMessage) => void>();
  private channel: BroadcastChannelLike | null = null;
  private closed = false;
  private readonly handleMessage = (event: MessageEvent) => {
    if (this.closed) return;
    if (!isSubtitleTransportMessage(event.data)) return;
    for (const listener of this.listeners) {
      listener(event.data);
    }
  };

  constructor(
    private readonly channelName: string = DEFAULT_SUBTITLE_CHANNEL,
    private readonly channelFactory: (
      name: string,
    ) => BroadcastChannelLike | null = defaultChannelFactory,
  ) {}

  private ensureChannel(): BroadcastChannelLike | null {
    if (this.closed) return null;
    if (this.channel) return this.channel;
    const created = this.channelFactory(this.channelName);
    if (!created) return null;
    created.addEventListener("message", this.handleMessage);
    this.channel = created;
    return created;
  }

  publish(message: SubtitleTransportMessage): void {
    const ch = this.ensureChannel();
    if (!ch) return;
    ch.postMessage(message);
  }

  subscribe(listener: (message: SubtitleTransportMessage) => void): () => void {
    this.ensureChannel();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.listeners.clear();
    if (this.channel) {
      this.channel.removeEventListener("message", this.handleMessage);
      this.channel.close();
      this.channel = null;
    }
  }
}

export class NoopSubtitleTransport implements SubtitleTransport {
  publish(): void {}

  subscribe(): () => void {
    return () => {};
  }

  close(): void {}
}

const utf8Encoder = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).byteLength;
}

export function sanitizeBidirectionalForShare(
  bidirectional: BidirectionalSettings,
): BidirectionalSettings {
  return {
    mode: bidirectional.mode,
    languageA: bidirectional.languageA,
    languageB: bidirectional.languageB,
    autoPauseOppositeDirection: bidirectional.autoPauseOppositeDirection,
  };
}

export function sanitizeSyncStateForShare(state: SubtitleSyncState): SubtitleSyncState {
  const sanitized: SubtitleSyncState = {
    entries: state.entries.slice(-MAX_SUBTITLE_ENTRIES),
    settings: state.settings,
    targetLanguageCode: state.targetLanguageCode,
    isRunning: state.isRunning,
  };
  if (state.connectionStatus !== undefined) {
    sanitized.connectionStatus = state.connectionStatus;
  }
  if (state.bidirectional !== undefined) {
    sanitized.bidirectional = sanitizeBidirectionalForShare(state.bidirectional);
  }
  if (state.audienceDisplay !== undefined) {
    sanitized.audienceDisplay = state.audienceDisplay;
  }
  if (state.activeDirection !== undefined) {
    sanitized.activeDirection = state.activeDirection;
  }
  return sanitized;
}

export function upsertSubtitleEntry(
  entries: SubtitleEntry[],
  entry: SubtitleEntry,
  maxEntries: number = MAX_SUBTITLE_ENTRIES,
): SubtitleEntry[] {
  const existingIndex = entries.findIndex((item) => item.id === entry.id);
  const next =
    existingIndex >= 0
      ? entries.map((item, idx) => (idx === existingIndex ? entry : item))
      : [...entries, entry];
  return next.length > maxEntries ? next.slice(-maxEntries) : next;
}

export function trimSyncStateToByteBudget(
  state: SubtitleSyncState,
  maxBytes: number = 48 * 1024,
): SubtitleSyncState {
  const sanitized = sanitizeSyncStateForShare(state);
  const fits = (candidate: SubtitleSyncState) =>
    utf8ByteLength(JSON.stringify({ type: "state-snapshot", state: candidate })) <= maxBytes;
  if (fits(sanitized)) {
    return sanitized;
  }
  let start = 1;
  while (start <= sanitized.entries.length) {
    const candidate: SubtitleSyncState = {
      ...sanitized,
      entries: sanitized.entries.slice(start),
    };
    if (fits(candidate)) {
      return candidate;
    }
    start += 1;
  }
  return {
    ...sanitized,
    entries: [],
  };
}

export function createDefaultSubtitleTransport(
  channelName: string = DEFAULT_SUBTITLE_CHANNEL,
): SubtitleTransport {
  if (typeof BroadcastChannel === "undefined") {
    return new NoopSubtitleTransport();
  }
  return new BroadcastChannelTransport(channelName);
}
