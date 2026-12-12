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
import { VadGate } from "~/features/audio/vad";
import { INITIAL_SUBTITLE_STATE, subtitleReducer } from "~/features/subtitles/state";
import {
  clampFontSizePx,
  getAudienceDisplaySettingsSnapshot,
  getBidirectionalSettingsSnapshot,
  getContextPresetSnapshot,
  getDisplaySettingsSnapshot,
  getServerAudienceDisplaySettingsSnapshot,
  getServerBidirectionalSettingsSnapshot,
  getServerContextPresetSnapshot,
  getServerDisplaySettingsSnapshot,
  getServerTargetLanguageSnapshot,
  getServerVadSettingsSnapshot,
  getTargetLanguageSnapshot,
  getVadSettingsSnapshot,
  saveAudienceDisplaySettings,
  saveBidirectionalSettings,
  saveContextPreset,
  saveDisplaySettings,
  saveTargetLanguage,
  saveVadSettings,
  subscribeStorage,
} from "~/features/subtitles/storage";
import {
  type AudienceDisplaySettings,
  type AudioSourceType,
  type BidirectionalSettings,
  type ContextPreset,
  type DisplaySettings,
  EMPTY_CONTEXT_PRESET,
  type VadSettings,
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
  type ActiveTranslationDirection,
  type DualDirectionTranscriptionEvent,
  DualDirectionTranslationManager,
} from "~/features/translation/dual-session";
import {
  type SubtitleSyncState,
  type SubtitleTransport,
  type SubtitleTransportMessage,
  createDefaultSubtitleTransport,
} from "~/features/transport/transport";
import {
  type RoomConnectionStatus,
  WebSocketRoomPublisher,
  buildRoomWebSocketUrl,
} from "~/features/transport/websocket-transport";

export interface UseTranslatorSessionOptions {
  canOperate: boolean;
  mediaDevices?: MediaDevicesLike | null;
  translationClient?: TranslationClient;
  secondaryTranslationClient?: TranslationClient;
  subtitleTransport?: SubtitleTransport;
  workletUrl?: string;
}

export interface SessionNotice {
  tone: "danger" | "warning" | "info";
  title: string;
  description: string;
  canRetry: boolean;
}

export interface RoomShareState {
  active: boolean;
  roomId: string | null;
  status: RoomConnectionStatus;
  viewerCount: number;
  watchUrl: string;
  speakerUrl: string;
  projectorUrl: string;
  error: string | null;
}

const INITIAL_ROOM_SHARE_STATE: RoomShareState = {
  active: false,
  roomId: null,
  status: "idle",
  viewerCount: 0,
  watchUrl: "",
  speakerUrl: "",
  projectorUrl: "",
  error: null,
};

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
  const vadSettings = useSyncExternalStore(
    subscribeStorage,
    getVadSettingsSnapshot,
    getServerVadSettingsSnapshot,
  );
  const bidirectional = useSyncExternalStore(
    subscribeStorage,
    getBidirectionalSettingsSnapshot,
    getServerBidirectionalSettingsSnapshot,
  );
  const audienceDisplay = useSyncExternalStore(
    subscribeStorage,
    getAudienceDisplaySettingsSnapshot,
    getServerAudienceDisplaySettingsSnapshot,
  );

  const [audioSource, setAudioSource] = useState<AudioSourceType>("mic");
  const [devices, setDevices] = useState<AudioInputDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [echoTargetLanguage, setEchoTargetLanguage] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("idle");
  const [statusDetail, setStatusDetail] = useState<string | undefined>(undefined);
  const [inputLevel, setInputLevel] = useState(0);
  const [vadSpeaking, setVadSpeaking] = useState(false);
  const [isMonitoringLevel, setIsMonitoringLevel] = useState(false);
  const [activeDirection, setActiveDirection] = useState<ActiveTranslationDirection>("both");
  const [notice, setNotice] = useState<SessionNotice | null>(null);
  const [appliedContextSnapshot, setAppliedContextSnapshot] = useState("");
  const [subtitleState, dispatchSubtitles] = useReducer(subtitleReducer, INITIAL_SUBTITLE_STATE);
  const [roomShare, setRoomShare] = useState<RoomShareState>(INITIAL_ROOM_SHARE_STATE);

  const contextValidation = useMemo(() => validateContextPreset(contextPreset), [contextPreset]);

  const primaryClient = useMemo(
    () => options.translationClient ?? new GeminiLiveClient(new EphemeralTokenAuthProvider()),
    [options.translationClient],
  );
  const secondaryClient = useMemo(
    () =>
      options.secondaryTranslationClient ?? new GeminiLiveClient(new EphemeralTokenAuthProvider()),
    [options.secondaryTranslationClient],
  );
  const dualManager = useMemo(
    () => new DualDirectionTranslationManager(primaryClient, secondaryClient),
    [primaryClient, secondaryClient],
  );
  const transport = useMemo(
    () => options.subtitleTransport ?? createDefaultSubtitleTransport(),
    [options.subtitleTransport],
  );
  const vadGate = useMemo(() => new VadGate(getVadSettingsSnapshot()), []);

  useValueChange(vadSettings, () => {
    vadGate.updateSettings(vadSettings);
  });

  const pipelineRef = useRef<AudioWorkletPipelineHandle | null>(null);
  const monitorPipelineRef = useRef<AudioWorkletPipelineHandle | null>(null);
  const roomPublisherRef = useRef<WebSocketRoomPublisher | null>(null);
  const activeRoomIdRef = useRef<string | null>(null);
  const activeSourceRef = useRef<AudioSourceType>("mic");
  const manualPausedRef = useRef(false);
  const autoPausedRef = useRef(false);
  const resumingFromAutoPauseRef = useRef(false);

  const selectedDeviceIdRef = useRef<string>(selectedDeviceId);
  selectedDeviceIdRef.current = selectedDeviceId;
  const targetLanguageRef = useRef<string>(targetLanguageCode);
  targetLanguageRef.current = targetLanguageCode;
  const vadSettingsRef = useRef<VadSettings>(vadSettings);
  vadSettingsRef.current = vadSettings;
  const bidirectionalRef = useRef<BidirectionalSettings>(bidirectional);
  bidirectionalRef.current = bidirectional;
  const audienceDisplayRef = useRef<AudienceDisplaySettings>(audienceDisplay);
  audienceDisplayRef.current = audienceDisplay;
  const connectionStatusRef = useRef<ConnectionStatus>(connectionStatus);
  connectionStatusRef.current = connectionStatus;

  const isRunning =
    connectionStatus === "connecting" ||
    connectionStatus === "connected" ||
    connectionStatus === "reconnecting";
  const isPaused = connectionStatus === "paused";
  const hasActivePipeline = isRunning || isPaused;

  const isContextApplied = isRunning && appliedContextSnapshot.length > 0;
  const hasUnappliedContextChanges =
    isRunning && contextValidation.systemInstruction !== appliedContextSnapshot;

  const latestSyncState = useLatest<SubtitleSyncState>({
    entries: subtitleState.entries,
    settings: displaySettings,
    targetLanguageCode,
    isRunning,
    connectionStatus,
    bidirectional,
    audienceDisplay,
    activeDirection,
  });

  const publishToAllTransports = useCallback(
    (message: SubtitleTransportMessage) => {
      transport.publish(message);
      roomPublisherRef.current?.publish(message);
    },
    [transport],
  );

  const resolveMediaDevices = useCallback((): MediaDevicesLike | null => {
    if (options.mediaDevices !== undefined) return options.mediaDevices;
    if (typeof navigator !== "undefined" && navigator.mediaDevices) {
      return navigator.mediaDevices;
    }
    return null;
  }, [options.mediaDevices]);

  const stopLevelMonitor = useCallback(async () => {
    const monitor = monitorPipelineRef.current;
    monitorPipelineRef.current = null;
    setIsMonitoringLevel(false);
    if (monitor) {
      await monitor.stop();
      setInputLevel(0);
    }
  }, []);

  const stopClientsOnly = useCallback(() => {
    dualManager.stop();
    primaryClient.stop();
    secondaryClient.stop();
    vadGate.reset();
    setVadSpeaking(false);
    setActiveDirection("both");
  }, [dualManager, primaryClient, secondaryClient, vadGate]);

  const stopSessionInternal = useCallback(
    async (nextNotice?: SessionNotice | null) => {
      manualPausedRef.current = false;
      autoPausedRef.current = false;
      resumingFromAutoPauseRef.current = false;
      const pipeline = pipelineRef.current;
      pipelineRef.current = null;
      if (pipeline) {
        await pipeline.stop();
      }
      stopClientsOnly();
      dispatchSubtitles({ type: "finalize-active" });
      setInputLevel(0);
      setConnectionStatus("idle");
      setStatusDetail(undefined);
      setAppliedContextSnapshot("");
      if (nextNotice !== undefined) {
        setNotice(nextNotice);
      }
    },
    [stopClientsOnly],
  );

  const stopRoomShare = useCallback(async () => {
    const publisher = roomPublisherRef.current;
    roomPublisherRef.current = null;
    publisher?.close();
    const roomId = activeRoomIdRef.current;
    activeRoomIdRef.current = null;
    setRoomShare(INITIAL_ROOM_SHARE_STATE);
    if (roomId && typeof fetch !== "undefined") {
      try {
        await fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
          method: "DELETE",
        });
      } catch {}
    }
  }, []);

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
    void stopLevelMonitor();
    void stopRoomShare();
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
    publishToAllTransports({
      type: "subtitle-sync",
      entries: subtitleState.entries,
    });
  });

  useValueChange(connectionStatus, () => {
    publishToAllTransports({
      type: "session-state",
      isRunning:
        connectionStatus === "connecting" ||
        connectionStatus === "connected" ||
        connectionStatus === "reconnecting",
      connectionStatus,
    });
  });

  useValueChange(activeDirection, () => {
    publishToAllTransports({
      type: "active-direction",
      direction: activeDirection,
    });
  });

  const configSyncSignature = `${bidirectional.mode}:${bidirectional.languageA}:${bidirectional.languageB}:${bidirectional.autoPauseOppositeDirection}:${audienceDisplay.projectorView}:${audienceDisplay.attendeeDefaultView}:${audienceDisplay.speakerDefaultView}`;
  useValueChange(configSyncSignature, () => {
    publishToAllTransports({
      type: "translation-config",
      bidirectional,
      audienceDisplay,
    });
  });

  const buildOneWayCallbacks = useCallback(
    () => ({
      onStatusChange: (status: ConnectionStatus, detail?: string) => {
        if (manualPausedRef.current || autoPausedRef.current) return;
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
        vadGate.reset();
        setVadSpeaking(false);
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
    [vadGate],
  );

  const buildDualCallbacks = useCallback(
    () => ({
      onStatusChange: (status: ConnectionStatus, detail?: string) => {
        if (manualPausedRef.current || autoPausedRef.current) return;
        setConnectionStatus(status);
        setStatusDetail(detail);
      },
      onTranscription: (event: DualDirectionTranscriptionEvent) => {
        dispatchSubtitles({
          type: "delta",
          delta: event.delta,
          sourceLanguageCode: event.sourceLanguageCode,
          targetLanguageCode: event.targetLanguageCode,
        });
      },
      onActiveDirectionChange: (direction: ActiveTranslationDirection) => {
        setActiveDirection(direction);
      },
      onError: (message: string) => {
        const activePipeline = pipelineRef.current;
        pipelineRef.current = null;
        if (activePipeline) {
          void activePipeline.stop();
        }
        vadGate.reset();
        setVadSpeaking(false);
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
    [vadGate],
  );

  const startActiveTranslationClients = useCallback(async () => {
    const systemInstruction = contextValidation.systemInstruction;
    setAppliedContextSnapshot(systemInstruction);
    const customVocabulary =
      contextValidation.customVocabulary.length > 0
        ? contextValidation.customVocabulary
        : undefined;

    if (bidirectionalRef.current.mode === "bidirectional") {
      await dualManager.start({
        languageA: bidirectionalRef.current.languageA,
        languageB: bidirectionalRef.current.languageB,
        autoPauseOppositeDirection: bidirectionalRef.current.autoPauseOppositeDirection,
        systemInstruction: systemInstruction || undefined,
        customVocabulary,
        callbacks: buildDualCallbacks(),
      });
      return;
    }

    await primaryClient.start({
      targetLanguageCode: targetLanguageRef.current,
      echoTargetLanguage,
      systemInstruction: systemInstruction || undefined,
      customVocabulary,
      callbacks: buildOneWayCallbacks(),
    });
  }, [
    buildDualCallbacks,
    buildOneWayCallbacks,
    contextValidation.customVocabulary,
    contextValidation.systemInstruction,
    dualManager,
    echoTargetLanguage,
    primaryClient,
  ]);

  const pauseSessionInternal = useCallback(
    (autoPaused: boolean) => {
      if (
        connectionStatusRef.current !== "connecting" &&
        connectionStatusRef.current !== "connected" &&
        connectionStatusRef.current !== "reconnecting"
      ) {
        return;
      }
      autoPausedRef.current = autoPaused;
      manualPausedRef.current = !autoPaused;
      stopClientsOnly();
      dispatchSubtitles({ type: "finalize-active" });
      setConnectionStatus("paused");
      setStatusDetail(
        autoPaused
          ? "無音が続いたため自動一時停止中（発話で自動再開します）"
          : "音声入力を維持したまま一時停止中",
      );
    },
    [stopClientsOnly],
  );

  const pauseSession = useCallback(() => {
    pauseSessionInternal(false);
  }, [pauseSessionInternal]);

  const startSessionRef = useRef<() => Promise<void>>(async () => {});

  const resumeSession = useCallback(async () => {
    if (!options.canOperate) return;
    if (contextValidation.isOverLimit) {
      setNotice({
        tone: "danger",
        title: "事前コンテキストの文字数上限を超えています",
        description: `背景・用語設定を ${contextValidation.maxChars.toLocaleString()} 文字以内に調整してから再開してください。`,
        canRetry: false,
      });
      return;
    }
    if (!pipelineRef.current) {
      await startSessionRef.current();
      return;
    }
    manualPausedRef.current = false;
    autoPausedRef.current = false;
    resumingFromAutoPauseRef.current = false;
    vadGate.reset();
    setNotice(null);
    setConnectionStatus("connecting");
    setStatusDetail(undefined);
    await startActiveTranslationClients();
  }, [
    contextValidation.isOverLimit,
    contextValidation.maxChars,
    options.canOperate,
    startActiveTranslationClients,
    vadGate,
  ]);

  const resumeSessionRef = useRef(resumeSession);
  resumeSessionRef.current = resumeSession;

  const micSupported = hydrated ? isMicrophoneCaptureSupported(resolveMediaDevices()) : true;
  const tabSupported = hydrated ? isTabAudioCaptureSupported(resolveMediaDevices()) : true;

  const startLevelMonitor = useCallback(async () => {
    if (pipelineRef.current || monitorPipelineRef.current) return;
    const mediaDevices = resolveMediaDevices();
    try {
      const stream = await captureMicrophone(selectedDeviceId || undefined, mediaDevices);
      void refreshDevices();
      const monitor = await startAudioWorkletPipeline(
        stream,
        options.workletUrl ?? "/audio-processor.worklet.js",
        {
          onPcmChunk: () => {},
          onLevel: (level) => {
            setInputLevel(level);
          },
          onTrackEnded: () => {
            void stopLevelMonitor();
          },
        },
      );
      monitorPipelineRef.current = monitor;
      setIsMonitoringLevel(true);
    } catch (error) {
      const description =
        error instanceof AudioCaptureError
          ? error.message
          : "マイク音量の確認を開始できませんでした。";
      setNotice({
        tone: "danger",
        title: "マイク音声を取得できません",
        description,
        canRetry: false,
      });
    }
  }, [options.workletUrl, refreshDevices, resolveMediaDevices, selectedDeviceId, stopLevelMonitor]);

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

    await stopLevelMonitor();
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
          onPcmChunk: (base64Pcm, rmsLevel) => {
            const currentVad = vadSettingsRef.current;
            const effectiveRms = typeof rmsLevel === "number" ? rmsLevel : currentVad.threshold;

            if (connectionStatusRef.current === "paused") {
              if (
                autoPausedRef.current &&
                !manualPausedRef.current &&
                !resumingFromAutoPauseRef.current &&
                effectiveRms >= currentVad.threshold
              ) {
                resumingFromAutoPauseRef.current = true;
                void resumeSessionRef.current();
              }
              return;
            }

            if (
              connectionStatusRef.current !== "connected" &&
              connectionStatusRef.current !== "connecting"
            ) {
              return;
            }

            const result = vadGate.processChunk(base64Pcm, effectiveRms);
            setVadSpeaking(result.isSpeaking);

            const isDual = bidirectionalRef.current.mode === "bidirectional";
            for (const chunk of result.chunksToSend) {
              if (isDual) {
                dualManager.sendAudioChunk(chunk);
              } else {
                primaryClient.sendAudioChunk(chunk);
              }
            }

            if (result.sendAudioStreamEnd) {
              if (isDual) {
                dualManager.sendAudioStreamEnd();
                dualManager.onSilence(vadGate.getRecentChunks());
              } else {
                primaryClient.sendAudioStreamEnd?.();
              }
            }

            if (result.shouldAutoPause) {
              pauseSessionInternal(true);
            }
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

    await startActiveTranslationClients();
  }, [
    audioSource,
    contextValidation.isOverLimit,
    contextValidation.maxChars,
    dualManager,
    options.canOperate,
    options.workletUrl,
    pauseSessionInternal,
    primaryClient,
    refreshDevices,
    resolveMediaDevices,
    selectedDeviceId,
    startActiveTranslationClients,
    stopLevelMonitor,
    stopSessionInternal,
    vadGate,
  ]);

  startSessionRef.current = startSession;

  const reconnectWithContext = useCallback(async () => {
    if (!options.canOperate || !isRunning || contextValidation.isOverLimit) {
      return;
    }
    setNotice(null);
    dispatchSubtitles({ type: "finalize-active" });
    stopClientsOnly();
    await startActiveTranslationClients();
  }, [
    contextValidation.isOverLimit,
    isRunning,
    options.canOperate,
    startActiveTranslationClients,
    stopClientsOnly,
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
      publishToAllTransports({ type: "display-settings", settings: next });
    },
    [displaySettings, publishToAllTransports],
  );

  const updateTargetLanguage = useCallback(
    (code: string) => {
      saveTargetLanguage(code);
      publishToAllTransports({ type: "target-language", targetLanguageCode: code });
    },
    [publishToAllTransports],
  );

  const updateVadSettings = useCallback(
    (patch: Partial<VadSettings>) => {
      saveVadSettings({
        ...vadSettings,
        ...patch,
      });
    },
    [vadSettings],
  );

  const updateBidirectionalSettings = useCallback(
    (patch: Partial<BidirectionalSettings>) => {
      const next: BidirectionalSettings = {
        ...bidirectional,
        ...patch,
      };
      saveBidirectionalSettings(next);
      publishToAllTransports({
        type: "translation-config",
        bidirectional: next,
        audienceDisplay,
      });
    },
    [audienceDisplay, bidirectional, publishToAllTransports],
  );

  const updateAudienceDisplaySettings = useCallback(
    (patch: Partial<AudienceDisplaySettings>) => {
      const next: AudienceDisplaySettings = {
        ...audienceDisplay,
        ...patch,
      };
      saveAudienceDisplaySettings(next);
      publishToAllTransports({
        type: "translation-config",
        bidirectional,
        audienceDisplay: next,
      });
    },
    [audienceDisplay, bidirectional, publishToAllTransports],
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
    publishToAllTransports({ type: "clear" });
  }, [publishToAllTransports]);

  const dismissNotice = useCallback(() => {
    setNotice(null);
  }, []);

  const startRoomShare = useCallback(async () => {
    if (!options.canOperate || typeof window === "undefined") {
      return;
    }
    await stopRoomShare();
    setRoomShare({
      ...INITIAL_ROOM_SHARE_STATE,
      active: true,
      status: "connecting",
    });
    try {
      const response = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot: latestSyncState.current }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "共有ルームを作成できませんでした。");
      }
      const { roomId, publisherToken } = (await response.json()) as {
        roomId: string;
        publisherToken: string;
      };
      const origin = window.location.origin;
      const watchUrl = `${origin}/watch/${encodeURIComponent(roomId)}?mode=attendee`;
      const speakerUrl = `${origin}/watch/${encodeURIComponent(roomId)}?mode=speaker`;
      const projectorUrl = `${origin}/watch/${encodeURIComponent(roomId)}?mode=projector`;

      activeRoomIdRef.current = roomId;
      const publisher = new WebSocketRoomPublisher(
        buildRoomWebSocketUrl(origin, roomId, "publisher"),
        publisherToken,
        {
          onStatusChange: (status) => {
            setRoomShare((current) => ({ ...current, status }));
          },
          onViewerCountChange: (viewerCount) => {
            setRoomShare((current) => ({ ...current, viewerCount }));
          },
          onSyncRequest: () => latestSyncState.current,
        },
      );
      roomPublisherRef.current = publisher;
      setRoomShare({
        active: true,
        roomId,
        status: "connecting",
        viewerCount: 0,
        watchUrl,
        speakerUrl,
        projectorUrl,
        error: null,
      });
      publisher.start(latestSyncState.current);
    } catch (error) {
      setRoomShare({
        ...INITIAL_ROOM_SHARE_STATE,
        error: error instanceof Error ? error.message : "別端末共有の開始に失敗しました。",
      });
    }
  }, [latestSyncState, options.canOperate, stopRoomShare]);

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
    vadSettings,
    updateVadSettings,
    vadSpeaking,
    isMonitoringLevel,
    startLevelMonitor,
    stopLevelMonitor,
    bidirectional,
    updateBidirectionalSettings,
    activeDirection,
    audienceDisplay,
    updateAudienceDisplaySettings,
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
    isPaused,
    hasActivePipeline,
    inputLevel,
    notice,
    dismissNotice,
    subtitles: subtitleState.entries,
    micSupported,
    tabSupported,
    roomShare,
    startRoomShare,
    stopRoomShare,
    startSession,
    pauseSession,
    resumeSession,
    stopSession,
    clearSubtitles,
    refreshDevices,
  };
}
