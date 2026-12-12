import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_BIDIRECTIONAL_SETTINGS,
  DEFAULT_DISPLAY_SETTINGS,
  type SubtitleEntry,
} from "~/features/subtitles/types";
import { SubtitleStream } from "~/features/translator/components/SubtitleStream";

const entries: SubtitleEntry[] = [
  {
    id: "sub-1",
    timestamp: 1,
    sourceText: "Hello everyone, welcome.",
    translatedText: "皆さんこんにちは、ようこそ。",
    sourceLanguageCode: "en",
    targetLanguageCode: "ja",
    isFinal: true,
  },
  {
    id: "sub-2",
    timestamp: 2,
    sourceText: "質問があります",
    translatedText: "I have a question.",
    sourceLanguageCode: "ja",
    targetLanguageCode: "en",
    isFinal: true,
  },
];

function paneRows(container: HTMLElement, testId: string) {
  const pane = container.querySelector(`[data-testid="${testId}"]`);
  return Array.from(pane?.querySelectorAll("p[data-role]") ?? []).map((node) => ({
    role: node.getAttribute("data-role"),
    text: node.textContent,
  }));
}

describe("SubtitleStream bidirectional panes", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it("keeps language A first and dims each utterance's source in its own language pane", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <SubtitleStream
          entries={entries}
          settings={DEFAULT_DISPLAY_SETTINGS}
          targetLanguageCode="ja"
          isRunning
          bidirectional={DEFAULT_BIDIRECTIONAL_SETTINGS}
        />,
      );
    });

    const panes = Array.from(container.querySelectorAll("section.lt-subtitle-pane"));
    expect(panes.map((pane) => pane.getAttribute("aria-label"))).toEqual(["日本語", "英語"]);

    expect(paneRows(container, "source-subtitle-pane")).toEqual([
      { role: "target-text", text: "皆さんこんにちは、ようこそ。" },
      { role: "source-text", text: "質問があります" },
    ]);
    expect(paneRows(container, "target-subtitle-pane")).toEqual([
      { role: "source-text", text: "Hello everyone, welcome." },
      { role: "target-text", text: "I have a question." },
    ]);

    await act(async () => {
      root.unmount();
    });
  });
});
