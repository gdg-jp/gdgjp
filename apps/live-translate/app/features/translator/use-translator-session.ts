import { useHydrated, useLatest, useMountEffect, useValueChange } from "@gdgjp/gdg-lib/react";
import { useCallback, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import {
  AudioCaptureError,
  type AudioInputDeviceOption,
  type AudioWorkletPipelineHandle,
  type MediaDevicesLike,
  captureMicrophone,
  captureTabAudio,
  isMicrophoneCaptureSupported,
  isTabAudioCaptureSupported,
  listAudioInputDevices,
  startAudioWorkletPipeline,
} from "~/features/audio/capture";
import { INITIAL_SUBTITLE_STATE, subtitleReducer } from "~/features/subtitles/state";
import {
  clampFontSizePx,
  getContextPresetSnapshot,
  getDisplaySettingsSnapshot,
  getServerContextPresetSnapshot,
  getServerDisplaySettingsSnapshot,
  getServerTargetLanguageSnapshot,
  getTargetLanguageSnapshot,
  saveContextPreset,
  saveDisplaySettings,
  saveTargetLanguage,
  subscribeStorage,
} from "~/features/subtitles/storage";
import {
  type AudioSourceType,
  type ContextPreset,
  type DisplaySettings,
  EMPTY_CONTEXT_PRESET,
} from "~/features/subtitles/types";
import { EphemeralTokenAuthProvider } from "~/features/translation/auth-provider";
import {
  type ConnectionStatus,
  GeminiLiveClient,
  type TranscriptionDelta,
  type TranslationClient,
} from "~/features/translation/client";
import { validateContextPreset } from "~/features/translation/context";
import {
  type SubtitleSyncState,
  type SubtitleTransport,
  createDefaultSubtitleTransport,
} from "~/features/transport/transport";

export interface UseTranslatorSessionOptions {
  canOperate: boolean;
  mediaDevices?: MediaDevicesLike | null;
  translationClient?: TranslationClient;
  subtitleTransport?: SubtitleTransport;
  workletUrl?: string;
}

export interface SessionNotice {
  tone: "danger" | "warning" | "info";
  title: string;
  description: string;
  canRetry: boolean;
}

export function useTranslatorSession(options: UseTranslatorSessionOptions) {
  const hydrated = useHydrated();
  const displaySettings = useSyncExternalStore(
    subscribeStorage,
    getDisplaySettingsSnapshot,
    getServerDisplaySettingsSnapshot,
  );
  const targetLanguageCode = useSyncExternalStore(
    subscribeStorage,
    getTargetLanguageSnapshot,
    getServerTargetLanguageSnapshot,
  );
  const contextPreset = useSyncExternalStore(
    subscribeStorage,
    getContextPresetSnapshot,
    getServerContextPresetSnapshot,
  );

  const [audioSource, setAudioSource] = useState<AudioSourceType>("mic");
  const [devices, setDevices] = useState<AudioInputDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [echoTargetLanguage, setEchoTargetLanguage] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("idle");
  const [statusDetail, setStatusDetail] = useState<string | undefined>(undefined);
  const [inputLevel, setInputLevel] = useState(0);
  const [notice, setNotice] = useState<SessionNotice | null>(null);
  const [appliedContextSnapshot, setAppliedContextSnapshot] = useState("");
  const [subtitleState, dispatchSubtitles] = useReducer(subtitleReducer, INITIAL_SUBTITLE_STATE);

  const contextValidation = useMemo(() => validateContextPreset(contextPreset), [contextPreset]);

  const client = useMemo(
    () => options.translationClient ?? new GeminiLiveClient(new EphemeralTokenAuthProvider()),
    [options.translationClient],
  );
  const transport = useMemo(
    () => options.subtitleTransport ?? createDefaultSubtitleTransport(),
    [options.subtitleTransport],
  );

  const pipelineRef = useRef<AudioWorkletPipelineHandle | null>(null);
  const activeSourceRef = useRef<AudioSourceType>("mic");
  const selectedDeviceIdRef = useRef<string>("");
  selectedDeviceIdRef.current = selectedDeviceId;
  const targetLanguageRef = useRef<string>(targetLanguageCode);
  targetLanguageRef.current = targetLanguageCode;

  const isRunning =
    connectionStatus === "connecting" ||
    connectionStatus === "connected" ||
    connectionStatus === "reconnecting";

  const isContextApplied = isRunning && appliedContextSnapshot.length > 0;
  const hasUnappliedContextChanges =
    isRunning && contextValidation.systemInstruction !== appliedContextSnapshot;

  const latestSyncState = useLatest<SubtitleSyncState>({
    entries: subtitleState.entries,
    settings: displaySettings,
    targetLanguageCode,
    isRunning,
  });

  const resolveMediaDevices = useCallback((): MediaDevicesLike | null => {
    if (options.mediaDevices !== undefined) return options.mediaDevices;
    if (typeof navigator !== "undefined" && navigator.mediaDevices) {
      return navigator.mediaDevices;
    }
    return null;
  }, [options.mediaDevices]);

  const stopSessionInternal = useCallback(
    async (nextNotice?: SessionNotice | null) => {
      const pipeline = pipelineRef.current;
      pipelineRef.current = null;
      if (pipeline) {
        await pipeline.stop();
      }
      client.stop();
      dispatchSubtitles({ type: "finalize-active" });
      setInputLevel(0);
      setConnectionStatus("idle");
      setStatusDetail(undefined);
      setAppliedContextSnapshot("");
      if (nextNotice !== undefined) {
        setNotice(nextNotice);
      }
    },
    [client],
  );

  const refreshDevices = useCallback(async () => {
    const mediaDevices = resolveMediaDevices();
    try {
      const list = await listAudioInputDevices(mediaDevices);
      setDevices(list);
      setSelectedDeviceId((current) => {
        if (current && list.some((device) => device.deviceId === current)) {
          return current;
        }
        return list[0]?.deviceId ?? "";
      });

      if (
        pipelineRef.current &&
        activeSourceRef.current === "mic" &&
        selectedDeviceIdRef.current &&
        !list.some((device) => device.deviceId === selectedDeviceIdRef.current)
      ) {
        void stopSessionInternal({
          tone: "warning",
          title: "選択中のマイクが切断されました",
          description: "マイクの接続を確認し、デバイスを再選択してから再開してください。",
          canRetry: true,
        });
      }
    } catch {}
  }, [resolveMediaDevices, stopSessionInternal]);

  const latestRefreshDevices = useLatest(refreshDevices);
  const latestCleanup = useLatest(() => {
    void stopSessionInternal(null);
    transport.close();
  });

  useMountEffect(() => {
    void latestRefreshDevices.current();
    const unsubTransport = transport.subscribe((message) => {
      if (message.type === "sync-request") {
        transport.publish({
          type: "state-snapshot",
          state: latestSyncState.current,
        });
      } else if (message.type === "display-settings") {
        saveDisplaySettings(message.settings);
      }
    });
    const eventTarget =
      typeof navigator !== "undefined" && navigator.mediaDevices
        ? (navigator.mediaDevices as unknown as EventTarget)
        : null;
    const onDeviceChange = () => {
      void latestRefreshDevices.current();
    };
    eventTarget?.addEventListener?.("devicechange", onDeviceChange);
    return () => {
      unsubTransport();
      eventTarget?.removeEventListener?.("devicechange", onDeviceChange);
      latestCleanup.current();
    };
  });

  const subtitleSyncSignature = useMemo(() => {
    const len = subtitleState.entries.length;
    const last = subtitleState.entries[len - 1];
    return `${len}:${last?.id ?? ""}:${last?.sourceText ?? ""}:${last?.translatedText ?? ""}:${last?.isFinal ?? ""}`;
  }, [subtitleState.entries]);

  useValueChange(subtitleSyncSignature, () => {
    transport.publish({
      type: "subtitle-sync",
      entries: subtitleState.entries,
    });
  });

  useValueChange(isRunning, () => {
    transport.publish({
      type: "session-state",
      isRunning,
    });
  });

  const buildClientCallbacks = useCallback(
    () => ({
      onStatusChange: (status: ConnectionStatus, detail?: string) => {
        setConnectionStatus(status);
        setStatusDetail(detail);
      },
      onTranscription: (delta: TranscriptionDelta) => {
        dispatchSubtitles({
          type: "delta",
          delta,
          targetLanguageCode: targetLanguageRef.current,
        });
      },
      onError: (message: string) => {
        const activePipeline = pipelineRef.current;
        pipelineRef.current = null;
        if (activePipeline) {
          void activePipeline.stop();
        }
        setInputLevel(0);
        setAppliedContextSnapshot("");
        setNotice({
          tone: "danger",
          title: "Gemini Live API 接続エラー",
          description: message,
          canRetry: true,
        });
      },
    }),
    [],
  );

  const micSupported = hydrated ? isMicrophoneCaptureSupported(resolveMediaDevices()) : true;
  const tabSupported = hydrated ? isTabAudioCaptureSupported(resolveMediaDevices()) : true;

  const startSession = useCallback(async () => {
    if (!options.canOperate) {
      setNotice({
        tone: "danger",
        title: "操作権限がありません",
        description: "翻訳セッションの開始には GDG チャプターのオーガナイザー権限が必要です。",
        canRetry: false,
      });
      return;
    }

    if (contextValidation.isOverLimit) {
      setNotice({
        tone: "danger",
        title: "事前コンテキストの文字数上限を超えています",
        description: `背景・用語設定を ${contextValidation.maxChars.toLocaleString()} 文字以内に調整してから翻訳を開始してください。`,
        canRetry: false,
      });
      return;
    }

    await stopSessionInternal(null);
    setNotice(null);
    activeSourceRef.current = audioSource;

    const mediaDevices = resolveMediaDevices();
    let stream: MediaStream;
    try {
      stream =
        audioSource === "mic"
          ? await captureMicrophone(selectedDeviceId || undefined, mediaDevices)
          : await captureTabAudio(mediaDevices);
      void refreshDevices();
    } catch (error) {
      const description =
        error instanceof AudioCaptureError ? error.message : "音声入力の開始に失敗しました。";
      setConnectionStatus("idle");
      setNotice({
        tone: "danger",
        title: audioSource === "mic" ? "マイク音声を取得できません" : "他タブ音声を取得できません",
        description,
        canRetry: true,
      });
      return;
    }

    try {
      const pipeline = await startAudioWorkletPipeline(
        stream,
        options.workletUrl ?? "/audio-processor.worklet.js",
        {
          onPcmChunk: (base64Pcm) => {
            client.sendAudioChunk(base64Pcm);
          },
          onLevel: (level) => {
            setInputLevel(level);
          },
          onTrackEnded: () => {
            const isMic = activeSourceRef.current === "mic";
            void stopSessionInternal({
              tone: "warning",
              title: isMic ? "選択中のマイクが切断されました" : "他タブ音声の共有が停止されました",
              description: isMic
                ? "マイクの再接続またはデバイス再選択を行ってください。"
                : "ブラウザUIからタブ共有が停止されたため、翻訳セッションを終了しました。",
              canRetry: true,
            });
          },
        },
      );
      pipelineRef.current = pipeline;
    } catch (error) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      const description =
        error instanceof AudioCaptureError
          ? error.message
          : "音声処理パイプラインを初期化できませんでした。";
      setConnectionStatus("error");
      setNotice({
        tone: "danger",
        title: "音声処理の初期化に失敗しました",
        description,
        canRetry: true,
      });
      return;
    }

    const systemInstruction = contextValidation.systemInstruction;
    setAppliedContextSnapshot(systemInstruction);

    await client.start({
      targetLanguageCode,
      echoTargetLanguage,
      systemInstruction: systemInstruction || undefined,
      customVocabulary:
        contextValidation.customVocabulary.length > 0
          ? contextValidation.customVocabulary
          : undefined,
      callbacks: buildClientCallbacks(),
    });
  }, [
    audioSource,
    buildClientCallbacks,
    client,
    contextValidation.customVocabulary,
    contextValidation.isOverLimit,
    contextValidation.maxChars,
    contextValidation.systemInstruction,
    echoTargetLanguage,
    options.canOperate,
    options.workletUrl,
    refreshDevices,
    resolveMediaDevices,
    selectedDeviceId,
    stopSessionInternal,
    targetLanguageCode,
  ]);

  const reconnectWithContext = useCallback(async () => {
    if (!options.canOperate || !isRunning || contextValidation.isOverLimit) {
      return;
    }
    setNotice(null);
    dispatchSubtitles({ type: "finalize-active" });
    client.stop();
    const systemInstruction = contextValidation.systemInstruction;
    setAppliedContextSnapshot(systemInstruction);
    await client.start({
      targetLanguageCode,
      echoTargetLanguage,
      systemInstruction: systemInstruction || undefined,
      customVocabulary:
        contextValidation.customVocabulary.length > 0
          ? contextValidation.customVocabulary
          : undefined,
      callbacks: buildClientCallbacks(),
    });
  }, [
    buildClientCallbacks,
    client,
    contextValidation.customVocabulary,
    contextValidation.isOverLimit,
    contextValidation.systemInstruction,
    echoTargetLanguage,
    isRunning,
    options.canOperate,
    targetLanguageCode,
  ]);

  const stopSession = useCallback(() => {
    void stopSessionInternal(null);
  }, [stopSessionInternal]);

  const updateDisplaySettings = useCallback(
    (patch: Partial<DisplaySettings>) => {
      const next: DisplaySettings = {
        ...displaySettings,
        ...patch,
        fontSizePx:
          patch.fontSizePx !== undefined
            ? clampFontSizePx(patch.fontSizePx)
            : displaySettings.fontSizePx,
      };
      saveDisplaySettings(next);
      transport.publish({ type: "display-settings", settings: next });
    },
    [displaySettings, transport],
  );

  const updateTargetLanguage = useCallback(
    (code: string) => {
      saveTargetLanguage(code);
      transport.publish({ type: "target-language", targetLanguageCode: code });
    },
    [transport],
  );

  const updateContextPreset = useCallback(
    (patch: Partial<ContextPreset>) => {
      saveContextPreset({
        ...contextPreset,
        ...patch,
      });
    },
    [contextPreset],
  );

  const clearContextPreset = useCallback(() => {
    saveContextPreset(EMPTY_CONTEXT_PRESET);
  }, []);

  const clearSubtitles = useCallback(() => {
    dispatchSubtitles({ type: "clear" });
    transport.publish({ type: "clear" });
  }, [transport]);

  const dismissNotice = useCallback(() => {
    setNotice(null);
  }, []);

  return {
    hydrated,
    audioSource,
    setAudioSource,
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    targetLanguageCode,
    updateTargetLanguage,
    echoTargetLanguage,
    setEchoTargetLanguage,
    displaySettings,
    updateDisplaySettings,
    contextPreset,
    contextValidation,
    isContextApplied,
    hasUnappliedContextChanges,
    updateContextPreset,
    clearContextPreset,
    reconnectWithContext,
    connectionStatus,
    statusDetail,
    isRunning,
    inputLevel,
    notice,
    dismissNotice,
    subtitles: subtitleState.entries,
    micSupported,
    tabSupported,
    startSession,
    stopSession,
    clearSubtitles,
    refreshDevices,
  };
}
