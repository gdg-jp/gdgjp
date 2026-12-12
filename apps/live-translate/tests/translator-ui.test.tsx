import { ThemeProvider } from "@gdgjp/design-system";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaDevicesLike } from "~/features/audio/capture";
import { saveBidirectionalSettings } from "~/features/subtitles/storage";
import { DEFAULT_BIDIRECTIONAL_SETTINGS } from "~/features/subtitles/types";
import type {
  TranslationClient,
  TranslationClientStartOptions,
} from "~/features/translation/client";
import { ContextDrawer } from "~/features/translator/components/ContextDrawer";
import { ControlHeader } from "~/features/translator/components/ControlHeader";
import { DisplaySettingsPopover } from "~/features/translator/components/DisplaySettingsPopover";
import { OperatorDock } from "~/features/translator/components/OperatorDock";
import { StatusBanner } from "~/features/translator/components/StatusBanner";
import { SubtitleStream } from "~/features/translator/components/SubtitleStream";
import {
  type SettingsSheetTab,
  TranslationSettingsSheet,
} from "~/features/translator/components/TranslationSettingsSheet";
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
  secondaryTranslationClient,
}: {
  canOperate?: boolean;
  mediaDevices: MediaDevicesLike;
  translationClient: TranslationClient;
  secondaryTranslationClient?: TranslationClient;
}) {
  const [contextOpen, setContextOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsSheetTab>("vad");
  const session = useTranslatorSession({
    canOperate,
    mediaDevices,
    translationClient,
    secondaryTranslationClient,
  });

  const handleOpenSettings = (tab: SettingsSheetTab = "vad") => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  return (
    <ThemeProvider storageKey="lt-test-theme" defaultTheme="dark">
      <div className="lt-shell">
        <ControlHeader
          user={{ name: "Organizer", email: "org@example.com", image: null }}
          accountsUrl="https://accounts.gdgs.jp"
          connectionStatus={session.connectionStatus}
          statusDetail={session.statusDetail}
          vadEnabled={session.vadSettings.enabled}
          vadSpeaking={session.vadSpeaking}
          bidirectional={session.bidirectional}
          activeDirection={session.activeDirection}
          isRoomSharing={session.roomShare.active}
          roomViewerCount={session.roomShare.viewerCount}
          hasContextContent={session.contextValidation.hasContent}
          contextOverLimit={session.contextValidation.isOverLimit}
          isContextApplied={session.isContextApplied}
          hasUnappliedContextChanges={session.hasUnappliedContextChanges}
          onOpenContextDrawer={() => setContextOpen(true)}
          onOpenSettings={handleOpenSettings}
          displayControls={
            <DisplaySettingsPopover
              settings={session.displaySettings}
              targetLanguageCode={session.targetLanguageCode}
              bidirectional={session.bidirectional}
              onUpdateSettings={session.updateDisplaySettings}
              onClearSubtitles={session.clearSubtitles}
              hasSubtitles={session.subtitles.length > 0}
            />
          }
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
          isPaused={session.isPaused}
          bidirectional={session.bidirectional}
        />
        <OperatorDock
          canOperate={canOperate}
          isRunning={session.isRunning}
          isPaused={session.isPaused}
          hasActivePipeline={session.hasActivePipeline}
          devices={session.devices}
          selectedDeviceId={session.selectedDeviceId}
          selectedMicIds={session.selectedMicIds}
          useDefaultMic={session.useDefaultMic}
          onToggleMicSelection={session.toggleMicSelection}
          onToggleDefaultMic={session.toggleDefaultMic}
          stagedTabSources={session.stagedTabSources}
          captureTabOnStart={session.captureTabOnStart}
          onCaptureTabOnStartChange={session.setCaptureTabOnStart}
          onStageTabSource={() => {
            void session.stageTabSource();
          }}
          onRemoveStagedTabSource={session.removeStagedTabSource}
          activeSources={session.activeSources}
          onAddLiveTabSource={() => {
            void session.addLiveTabSource("shared");
          }}
          onRemoveLiveSource={session.removeLiveSource}
          targetLanguageCode={session.targetLanguageCode}
          onTargetLanguageChange={session.updateTargetLanguage}
          inputLevel={session.inputLevel}
          activeSourceCount={session.activeSources.length}
          pendingSplitTabTarget={session.pendingSplitTabTarget}
          bidirectional={session.bidirectional}
          micSupported={session.micSupported}
          tabSupported={session.tabSupported}
          contextOverLimit={session.contextValidation.isOverLimit}
          onStart={() => {
            void session.startSession();
          }}
          onPause={session.pauseSession}
          onResume={() => {
            void session.resumeSession();
          }}
          onStop={session.stopSession}
          onOpenSettings={handleOpenSettings}
          onConnectPendingSplitTab={() => {
            void session.addLiveTabSource("toB");
          }}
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
        <TranslationSettingsSheet
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          initialTab={settingsTab}
          canOperate={canOperate}
          isRunning={session.isRunning}
          hasActivePipeline={session.hasActivePipeline}
          audioSource={session.audioSource}
          micSupported={session.micSupported}
          tabSupported={session.tabSupported}
          devices={session.devices}
          selectedDeviceId={session.selectedDeviceId}
          selectedMicIds={session.selectedMicIds}
          additionalMicIds={session.additionalMicIds}
          stagedTabSources={session.stagedTabSources}
          activeSources={session.activeSources}
          onToggleMicSelection={session.toggleMicSelection}
          onToggleAdditionalMic={session.toggleAdditionalMic}
          onStageTabSource={() => {
            void session.stageTabSource();
          }}
          onRemoveStagedTabSource={session.removeStagedTabSource}
          onAddLiveMicSource={(deviceId, direction) => {
            void session.addLiveMicSource(deviceId, direction);
          }}
          onAddLiveTabSource={(direction) => {
            void session.addLiveTabSource(direction);
          }}
          onRemoveLiveSource={session.removeLiveSource}
          inputLevel={session.inputLevel}
          vadSettings={session.vadSettings}
          vadSpeaking={session.vadSpeaking}
          isMonitoringLevel={session.isMonitoringLevel}
          onUpdateVadSettings={session.updateVadSettings}
          onStartLevelMonitor={() => {
            void session.startLevelMonitor();
          }}
          onStopLevelMonitor={() => {
            void session.stopLevelMonitor();
          }}
          echoTargetLanguage={session.echoTargetLanguage}
          onEchoTargetLanguageChange={session.setEchoTargetLanguage}
          bidirectional={session.bidirectional}
          onUpdateBidirectionalSettings={session.updateBidirectionalSettings}
          audienceDisplay={session.audienceDisplay}
          onUpdateAudienceDisplaySettings={session.updateAudienceDisplaySettings}
        />
      </div>
    </ThemeProvider>
  );
}

async function openDisplayPopover() {
  const trigger = Array.from(document.body.querySelectorAll("button")).find(
    (btn) => btn.textContent?.trim() === "表示",
  );
  if (trigger?.getAttribute("aria-expanded") === "true") return;
  await act(async () => {
    trigger?.click();
  });
}

function findBodyButton(label: string) {
  return Array.from(document.body.querySelectorAll("button")).find(
    (btn) => btn.textContent?.trim() === label,
  );
}

describe("translator UI integration", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    window.localStorage.clear();
    saveBidirectionalSettings({ ...DEFAULT_BIDIRECTIONAL_SETTINGS, mode: "one-way" });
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
      sendAudioStreamEnd: vi.fn(),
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

    await openDisplayPopover();
    const jaOnlyButton = findBodyButton("日本語のみ");
    await act(async () => {
      jaOnlyButton?.click();
    });
    expect(container.textContent).toContain("こんにちは GDG");
    expect(container.textContent).not.toContain("Hello GDG");

    const sourceOnlyButton = findBodyButton("原文のみ");
    await act(async () => {
      sourceOnlyButton?.click();
    });
    expect(container.textContent).toContain("Hello GDG");
    expect(container.textContent).not.toContain("こんにちは GDG");

    const largerButton = document.body.querySelector(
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
      sendAudioStreamEnd: vi.fn(),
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
      sendAudioStreamEnd: vi.fn(),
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
      btn.textContent?.includes("用語・概要"),
    );
    await act(async () => {
      openDrawerButton?.click();
    });

    const inputs = Array.from(document.body.querySelectorAll("input, textarea"));
    const titleInput = inputs[0] as HTMLInputElement;
    const topicArea = inputs[1] as HTMLTextAreaElement;
    const termInput = inputs[2] as HTMLInputElement;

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
      setInputValue(termInput, "Durable Objects");
    });
    await act(async () => {
      termInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(document.body.textContent).toContain("Durable Objects");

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
      btn.textContent?.includes("変更を反映"),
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

  it("opens settings sheet, pauses/resumes without dropping capture stream, and handles bidirectional Q&A subtitles", async () => {
    const primaryCalls: TranslationClientStartOptions[] = [];
    const secondaryCalls: TranslationClientStartOptions[] = [];
    const primaryClient: TranslationClient = {
      start: vi.fn(async (options) => {
        primaryCalls.push(options);
        options.callbacks.onStatusChange("connected");
      }),
      sendAudioChunk: vi.fn(),
      sendAudioStreamEnd: vi.fn(),
      stop: vi.fn(),
    };
    const secondaryClient: TranslationClient = {
      start: vi.fn(async (options) => {
        secondaryCalls.push(options);
        options.callbacks.onStatusChange("connected");
      }),
      sendAudioChunk: vi.fn(),
      sendAudioStreamEnd: vi.fn(),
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
      root.render(
        <Harness
          mediaDevices={mediaDevices}
          translationClient={primaryClient}
          secondaryTranslationClient={secondaryClient}
        />,
      );
    });

    const settingsBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.getAttribute("aria-label") === "詳細設定を開く",
    );
    expect(settingsBtn).toBeTruthy();

    await act(async () => {
      settingsBtn?.click();
    });

    expect(document.body.textContent).toContain("詳細設定");
    expect(document.body.textContent).toContain("無音時に Gemini 送信を停止");

    const modeTab = Array.from(document.body.querySelectorAll('[role="tab"]')).find((tab) =>
      tab.textContent?.includes("双方向・画面"),
    ) as HTMLElement | undefined;
    expect(modeTab).toBeTruthy();
    await act(async () => {
      modeTab?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      modeTab?.click();
    });

    const bidirButton = Array.from(document.body.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("双方向（Q&A）"),
    );
    expect(bidirButton).toBeTruthy();
    await act(async () => {
      bidirButton?.click();
    });

    const closeSheetBtn = Array.from(document.body.querySelectorAll("button")).find(
      (btn) => btn.getAttribute("aria-label") === "Close" || btn.textContent?.trim() === "閉じる",
    );
    await act(async () => {
      closeSheetBtn?.click();
    });

    const startBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("翻訳を開始"),
    );
    await act(async () => {
      startBtn?.click();
    });

    expect(primaryCalls).toHaveLength(1);
    expect(secondaryCalls).toHaveLength(1);
    expect(mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);

    await act(async () => {
      primaryCalls[0]?.callbacks.onTranscription({
        sourceText: "Good morning",
        translatedText: "おはようございます",
        isFinal: true,
      });
      secondaryCalls[0]?.callbacks.onTranscription({
        sourceText: "質問があります",
        translatedText: "I have a question",
        isFinal: true,
      });
    });

    expect(container.textContent).toContain("おはようございます");
    expect(container.textContent).toContain("I have a question");

    await openDisplayPopover();
    const langAOnlyBtn = findBodyButton("日本語のみ");
    await act(async () => {
      langAOnlyBtn?.click();
    });
    expect(container.textContent).toContain("おはようございます");
    expect(container.textContent).not.toContain("I have a question");

    const bothBtn = findBodyButton("両方表示");
    await act(async () => {
      bothBtn?.click();
    });
    expect(container.textContent).toContain("おはようございます");
    expect(container.textContent).toContain("I have a question");

    const pauseBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("一時停止"),
    );
    await act(async () => {
      pauseBtn?.click();
    });

    expect(container.textContent).toContain("一時停止中");
    expect(audioTrack.stop).not.toHaveBeenCalled();

    const resumeBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("再開"),
    );
    await act(async () => {
      resumeBtn?.click();
    });

    expect(mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
    expect(primaryCalls).toHaveLength(2);
    expect(secondaryCalls).toHaveLength(2);

    await act(async () => {
      root.unmount();
    });
  });

  it("mixes multiple microphones + live tab audio simultaneously and supports split bidirectional inputs", async () => {
    const primaryClient: TranslationClient = {
      start: vi.fn(async (options) => {
        options.callbacks.onStatusChange("connected");
      }),
      sendAudioChunk: vi.fn(),
      sendAudioStreamEnd: vi.fn(),
      stop: vi.fn(),
    };
    const secondaryClient: TranslationClient = {
      start: vi.fn(async (options) => {
        options.callbacks.onStatusChange("connected");
      }),
      sendAudioChunk: vi.fn(),
      sendAudioStreamEnd: vi.fn(),
      stop: vi.fn(),
    };

    const makeAudioTrack = () => ({
      kind: "audio",
      stop: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn().mockResolvedValue([
        { kind: "audioinput", deviceId: "mic-1", label: "Mic 1" },
        { kind: "audioinput", deviceId: "mic-2", label: "Mic 2" },
      ] as MediaDeviceInfo[]),
      getUserMedia: vi.fn(async () => {
        return new FakeMediaStream([makeAudioTrack()]) as unknown as MediaStream;
      }),
      getDisplayMedia: vi.fn(async () => {
        return new FakeMediaStream([
          {
            kind: "video",
            stop: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
          makeAudioTrack(),
        ]) as unknown as MediaStream;
      }),
    };

    const root = createRoot(container);
    await act(async () => {
      root.render(
        <Harness
          mediaDevices={mediaDevices}
          translationClient={primaryClient}
          secondaryTranslationClient={secondaryClient}
        />,
      );
    });

    const settingsBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.getAttribute("aria-label") === "詳細設定を開く",
    );
    await act(async () => {
      settingsBtn?.click();
    });

    const extraMicSwitch = document.body.querySelector(
      'button[aria-label="マイク Mic 2 を同時に使用"]',
    ) as HTMLButtonElement | null;
    expect(extraMicSwitch).toBeTruthy();
    await act(async () => {
      extraMicSwitch?.click();
    });

    const stageTabBtn = Array.from(document.body.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("他タブ音声を追加"),
    );
    await act(async () => {
      stageTabBtn?.click();
    });
    expect(mediaDevices.getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("タブ音声 1");

    const closeBtn = Array.from(document.body.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "閉じる",
    );
    await act(async () => {
      closeBtn?.click();
    });

    const startBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("翻訳を開始"),
    );
    await act(async () => {
      startBtn?.click();
    });

    expect(mediaDevices.getUserMedia).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("複数入力 (3)");

    await act(async () => {
      settingsBtn?.click();
    });
    expect(document.body.textContent).toContain("稼働中: 3 件");

    const stopBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("翻訳を停止"),
    );
    await act(async () => {
      stopBtn?.click();
    });

    const modeTab = Array.from(document.body.querySelectorAll('[role="tab"]')).find((tab) =>
      tab.textContent?.includes("双方向・画面"),
    ) as HTMLElement | undefined;
    await act(async () => {
      modeTab?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      modeTab?.click();
    });

    const bidirRadio = Array.from(document.body.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("双方向（Q&A）"),
    );
    await act(async () => {
      bidirRadio?.click();
    });

    const splitRadio = Array.from(document.body.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("方向別に入力を分ける"),
    );
    await act(async () => {
      splitRadio?.click();
    });

    const closeBtn2 = Array.from(document.body.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "閉じる",
    );
    await act(async () => {
      closeBtn2?.click();
    });

    const startSplitBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("翻訳を開始"),
    );
    await act(async () => {
      startSplitBtn?.click();
    });

    expect(mediaDevices.getUserMedia).toHaveBeenCalledTimes(4);
    expect(primaryClient.start).toHaveBeenCalledTimes(2);
    expect(secondaryClient.start).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
  });
});
