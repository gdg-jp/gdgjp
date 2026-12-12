import { ThemeProvider } from "@gdgjp/design-system";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaDevicesLike } from "~/features/audio/capture";
import type {
  TranslationClient,
  TranslationClientStartOptions,
} from "~/features/translation/client";
import { ContextDrawer } from "~/features/translator/components/ContextDrawer";
import { ControlHeader } from "~/features/translator/components/ControlHeader";
import { DisplayControlBar } from "~/features/translator/components/DisplayControlBar";
import { StatusBanner } from "~/features/translator/components/StatusBanner";
import { SubtitleStream } from "~/features/translator/components/SubtitleStream";
import { useTranslatorSession } from "~/features/translator/use-translator-session";

class FakeAudioContext {
  state = "running";
  audioWorklet = {
    addModule: vi.fn().mockResolvedValue(undefined),
  };
  createMediaStreamSource() {
    return { connect: vi.fn(), disconnect: vi.fn() };
  }
  resume() {
    return Promise.resolve();
  }
  close() {
    return Promise.resolve();
  }
}

class FakeAudioWorkletNode {
  port = { onmessage: null as ((event: MessageEvent) => void) | null };
  disconnect() {}
}

class FakeMediaStream {
  constructor(
    private readonly tracks: Array<{
      kind: string;
      stop: () => void;
      addEventListener: () => void;
      removeEventListener: () => void;
    }>,
  ) {}
  getTracks() {
    return this.tracks;
  }
  getVideoTracks() {
    return this.tracks.filter((track) => track.kind === "video");
  }
  getAudioTracks() {
    return this.tracks.filter((track) => track.kind === "audio");
  }
}

function Harness({
  canOperate = true,
  mediaDevices,
  translationClient,
}: {
  canOperate?: boolean;
  mediaDevices: MediaDevicesLike;
  translationClient: TranslationClient;
}) {
  const [contextOpen, setContextOpen] = useState(false);
  const session = useTranslatorSession({
    canOperate,
    mediaDevices,
    translationClient,
  });

  return (
    <ThemeProvider storageKey="lt-test-theme" defaultTheme="dark">
      <div className="lt-shell">
        <ControlHeader
          user={{ name: "Organizer", email: "org@example.com", image: null }}
          accountsUrl="https://accounts.gdgs.jp"
          canOperate={canOperate}
          connectionStatus={session.connectionStatus}
          statusDetail={session.statusDetail}
          isRunning={session.isRunning}
          audioSource={session.audioSource}
          onAudioSourceChange={session.setAudioSource}
          devices={session.devices}
          selectedDeviceId={session.selectedDeviceId}
          onSelectedDeviceChange={session.setSelectedDeviceId}
          targetLanguageCode={session.targetLanguageCode}
          onTargetLanguageChange={session.updateTargetLanguage}
          echoTargetLanguage={session.echoTargetLanguage}
          onEchoTargetLanguageChange={session.setEchoTargetLanguage}
          inputLevel={session.inputLevel}
          micSupported={session.micSupported}
          tabSupported={session.tabSupported}
          contextOverLimit={session.contextValidation.isOverLimit}
          isContextApplied={session.isContextApplied}
          hasUnappliedContextChanges={session.hasUnappliedContextChanges}
          onStart={() => {
            void session.startSession();
          }}
          onStop={session.stopSession}
        />
        <DisplayControlBar
          settings={session.displaySettings}
          targetLanguageCode={session.targetLanguageCode}
          onUpdateSettings={session.updateDisplaySettings}
          onClearSubtitles={session.clearSubtitles}
          hasSubtitles={session.subtitles.length > 0}
          onOpenContextDrawer={() => setContextOpen(true)}
          hasContextContent={session.contextValidation.hasContent}
          contextOverLimit={session.contextValidation.isOverLimit}
          hasUnappliedContextChanges={session.hasUnappliedContextChanges}
        />
        <StatusBanner
          canOperate={canOperate}
          micSupported={session.micSupported}
          tabSupported={session.tabSupported}
          hydrated={session.hydrated}
          notice={session.notice}
          onRetry={() => {
            void session.startSession();
          }}
          onDismiss={session.dismissNotice}
        />
        <SubtitleStream
          entries={session.subtitles}
          settings={session.displaySettings}
          targetLanguageCode={session.targetLanguageCode}
          isRunning={session.isRunning}
        />
        <ContextDrawer
          open={contextOpen}
          onOpenChange={setContextOpen}
          preset={session.contextPreset}
          validation={session.contextValidation}
          isRunning={session.isRunning}
          isApplied={session.isContextApplied}
          hasUnappliedChanges={session.hasUnappliedContextChanges}
          onUpdatePreset={session.updateContextPreset}
          onClearPreset={session.clearContextPreset}
          onApplyAndReconnect={() => {
            void session.reconnectWithContext();
          }}
        />
      </div>
    </ThemeProvider>
  );
}

describe("translator UI integration", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    window.localStorage.clear();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
    vi.stubGlobal("MediaStream", FakeMediaStream);
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.unstubAllGlobals();
  });

  it("streams transcriptions, switches language display modes, and updates font size", async () => {
    let startOptions: TranslationClientStartOptions | null = null;
    const mockClient: TranslationClient = {
      start: vi.fn(async (options) => {
        startOptions = options;
        options.callbacks.onStatusChange("connected");
      }),
      sendAudioChunk: vi.fn(),
      stop: vi.fn(),
    };

    const audioTrack = {
      kind: "audio",
      stop: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn().mockResolvedValue([
        { kind: "audioinput", deviceId: "mic-1", label: "Mic 1" },
        { kind: "audioinput", deviceId: "mic-2", label: "Mic 2" },
      ] as MediaDeviceInfo[]),
      getUserMedia: vi
        .fn()
        .mockResolvedValue(new FakeMediaStream([audioTrack]) as unknown as MediaStream),
      getDisplayMedia: vi.fn(),
    };

    const root = createRoot(container);
    await act(async () => {
      root.render(<Harness mediaDevices={mediaDevices} translationClient={mockClient} />);
    });

    const startButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("翻訳を開始"),
    );
    expect(startButton).toBeTruthy();

    await act(async () => {
      startButton?.click();
    });

    expect(mockClient.start).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("翻訳中");

    await act(async () => {
      startOptions?.callbacks.onTranscription({
        sourceText: "Hello GDG",
        translatedText: "こんにちは GDG",
        isFinal: true,
      });
    });

    expect(container.textContent).toContain("Hello GDG");
    expect(container.textContent).toContain("こんにちは GDG");

    const jaOnlyButton = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "日本語のみ",
    );
    await act(async () => {
      jaOnlyButton?.click();
    });
    expect(container.textContent).toContain("こんにちは GDG");
    expect(container.textContent).not.toContain("Hello GDG");

    const sourceOnlyButton = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "原文のみ",
    );
    await act(async () => {
      sourceOnlyButton?.click();
    });
    expect(container.textContent).toContain("Hello GDG");
    expect(container.textContent).not.toContain("こんにちは GDG");

    const largerButton = container.querySelector(
      'button[aria-label="文字サイズを大きくする"]',
    ) as HTMLButtonElement;
    await act(async () => {
      largerButton.click();
    });
    const subtitleBox = container.querySelector(
      '[data-testid="subtitle-container"]',
    ) as HTMLElement;
    expect(subtitleBox.style.getPropertyValue("--subtitle-font-size")).toBe("36px");

    await act(async () => {
      root.unmount();
    });
  });

  it("shows permission error banner when microphone permission is denied and disables start for non-organizers", async () => {
    const denied = new Error("Denied");
    denied.name = "NotAllowedError";

    const mockClient: TranslationClient = {
      start: vi.fn(),
      sendAudioChunk: vi.fn(),
      stop: vi.fn(),
    };
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn().mockResolvedValue([]),
      getUserMedia: vi.fn().mockRejectedValue(denied),
      getDisplayMedia: vi.fn(),
    };

    const root = createRoot(container);
    await act(async () => {
      root.render(
        <Harness canOperate={false} mediaDevices={mediaDevices} translationClient={mockClient} />,
      );
    });

    expect(container.textContent).toContain("閲覧のみ可能");
    const disabledStart = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("翻訳を開始"),
    );
    expect(disabledStart?.disabled).toBe(true);

    await act(async () => {
      root.render(
        <Harness canOperate={true} mediaDevices={mediaDevices} translationClient={mockClient} />,
      );
    });

    const enabledStart = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("翻訳を開始"),
    );
    await act(async () => {
      enabledStart?.click();
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("マイク音声を取得できません");

    await act(async () => {
      root.unmount();
    });
  });

  it("T-12, T-13 & T-14: enforces context limit, passes systemInstruction on start, and reconnects on edit", async () => {
    const startCalls: TranslationClientStartOptions[] = [];
    const mockClient: TranslationClient = {
      start: vi.fn(async (options) => {
        startCalls.push(options);
        options.callbacks.onStatusChange("connected");
      }),
      sendAudioChunk: vi.fn(),
      stop: vi.fn(),
    };

    const audioTrack = {
      kind: "audio",
      stop: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi
        .fn()
        .mockResolvedValue([
          { kind: "audioinput", deviceId: "mic-1", label: "Mic 1" },
        ] as MediaDeviceInfo[]),
      getUserMedia: vi
        .fn()
        .mockResolvedValue(new FakeMediaStream([audioTrack]) as unknown as MediaStream),
      getDisplayMedia: vi.fn(),
    };

    const root = createRoot(container);
    await act(async () => {
      root.render(<Harness mediaDevices={mediaDevices} translationClient={mockClient} />);
    });

    const openDrawerButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("背景・用語設定"),
    );
    await act(async () => {
      openDrawerButton?.click();
    });

    const inputs = Array.from(document.body.querySelectorAll("input, textarea"));
    const titleInput = inputs[0] as HTMLInputElement;
    const topicArea = inputs[1] as HTMLTextAreaElement;
    const glossaryArea = inputs[2] as HTMLTextAreaElement;

    const setInputValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      setter?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };

    await act(async () => {
      setInputValue(topicArea, "x".repeat(4005));
    });

    expect(document.body.textContent).toContain("文字数上限を超えています");
    const startBtnDuringOverLimit = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("翻訳を開始"),
    );
    expect(startBtnDuringOverLimit?.disabled).toBe(true);

    await act(async () => {
      setInputValue(titleInput, "Workers Deep Dive");
      setInputValue(topicArea, "Edge runtime talk.");
      setInputValue(glossaryArea, "Durable Objects = 状態付きエッジ");
    });

    const startBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("翻訳を開始"),
    );
    expect(startBtn?.disabled).toBe(false);

    await act(async () => {
      startBtn?.click();
    });

    expect(startCalls).toHaveLength(1);
    expect(startCalls[0]?.systemInstruction).toContain("Workers Deep Dive");
    expect(startCalls[0]?.customVocabulary).toEqual(["Durable Objects"]);

    await act(async () => {
      setInputValue(titleInput, "Workers Deep Dive v2");
    });

    const reconnectBtn = Array.from(document.body.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("変更を適用して再接続"),
    );
    expect(reconnectBtn?.disabled).toBe(false);

    await act(async () => {
      reconnectBtn?.click();
    });

    expect(mockClient.stop).toHaveBeenCalled();
    expect(startCalls).toHaveLength(2);
    expect(startCalls[1]?.systemInstruction).toContain("Workers Deep Dive v2");

    await act(async () => {
      root.unmount();
    });
  });
});
