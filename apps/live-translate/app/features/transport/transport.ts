import type { DisplaySettings, SubtitleEntry } from "~/features/subtitles/types";

export type SubtitleTransportMessage =
  | { type: "subtitle-sync"; entries: SubtitleEntry[] }
  | { type: "display-settings"; settings: DisplaySettings }
  | { type: "clear" };

export interface SubtitleTransport {
  publish: (message: SubtitleTransportMessage) => void;
  subscribe: (listener: (message: SubtitleTransportMessage) => void) => () => void;
  close: () => void;
}

export class NoopSubtitleTransport implements SubtitleTransport {
  publish(): void {}

  subscribe(): () => void {
    return () => {};
  }

  close(): void {}
}
