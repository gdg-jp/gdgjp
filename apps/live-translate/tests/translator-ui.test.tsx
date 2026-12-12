import { ThemeProvider } from "@gdgjp/design-system";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaDevicesLike } from "~/features/audio/capture";
import type {
  TranslationClient,
  TranslationClientStartOptions,
} from "~/features/translation/client";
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
});
