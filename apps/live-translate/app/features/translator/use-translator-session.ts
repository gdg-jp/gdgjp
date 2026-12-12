import {
  useHydrated,
  useInterval,
  useLatest,
  useMountEffect,
  useValueChange,
} from "@gdgjp/gdg-lib/react";
import { useCallback, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import {
  type ActiveAudioSource,
  AudioCaptureError,
  type AudioInputDeviceOption,
  type AudioWorkletPipelineHandle,
  type MediaDevicesLike,
  type NamedMediaStream,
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
  type SubtitleEntry,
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
  EMPTY_USAGE_STATS,
  type UsageStats,
  base64PcmDurationMs,
} from "~/features/translation/usage";
import {
  type SubtitleSyncState,
  type SubtitleTransport,
  type SubtitleTransportMessage,
  createDefaultSubtitleTransport,
  sanitizeBidirectionalForShare,
  trimSyncStateToByteBudget,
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

export interface StagedTabSource {
  id: string;
  label: string;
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
  const [selectedMicIds, setSelectedMicIds] = useState<string[]>([]);
  const [useDefaultMic, setUseDefaultMic] = useState(true);
  const [stagedTabSources, setStagedTabSources] = useState<StagedTabSource[]>([]);
  const [captureTabOnStart, setCaptureTabOnStart] = useState(false);
  const [activeSources, setActiveSources] = useState<ActiveAudioSource[]>([]);
  const [pendingSplitTabTarget, setPendingSplitTabTarget] = useState<"toB" | null>(null);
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
  const [usageStats, setUsageStats] = useState<UsageStats>(EMPTY_USAGE_STATS);
  const usageRef = useRef<UsageStats>({ ...EMPTY_USAGE_STATS });
  const usageTickAtRef = useRef<number | null>(null);

  const contextValidation = useMemo(() => validateContextPreset(contextPreset), [contextPreset]);

  useInterval(
    () => {
      const now = Date.now();
      const last = usageTickAtRef.current ?? now;
      usageTickAtRef.current = now;
      if (connectionStatusRef.current === "connected") {
        usageRef.current.translatingMs += now - last;
      }
      setUsageStats({ ...usageRef.current });
    },
    connectionStatus === "idle" || connectionStatus === "error" ? null : 1000,
  );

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
  const secondaryVadGate = useMemo(() => new VadGate(getVadSettingsSnapshot()), []);

  useValueChange(vadSettings, () => {
    vadGate.updateSettings(vadSettings);
    secondaryVadGate.updateSettings(vadSettings);
  });

  const pipelineRef = useRef<AudioWorkletPipelineHandle | null>(null);
  const secondaryPipelineRef = useRef<AudioWorkletPipelineHandle | null>(null);
  const monitorPipelineRef = useRef<AudioWorkletPipelineHandle | null>(null);
  const roomPublisherRef = useRef<WebSocketRoomPublisher | null>(null);
  const activeRoomIdRef = useRef<string | null>(null);
  const activeSourceRef = useRef<AudioSourceType>("mic");
  const manualPausedRef = useRef(false);
  const autoPausedRef = useRef(false);
  const resumingFromAutoPauseRef = useRef(false);
  const sourceSeqRef = useRef(0);
  const stagedTabSeqRef = useRef(0);
  const micSelectionTouchedRef = useRef(false);
  const stagedTabStreamsRef = useRef(
    new Map<string, { stream: MediaStream; cleanupEnded: () => void }>(),
  );
  const prevPublishedEntriesRef = useRef<SubtitleEntry[]>(INITIAL_SUBTITLE_STATE.entries);
  const levelARef = useRef(0);
  const levelBRef = useRef(0);

  const selectedDeviceId = selectedMicIds[0] ?? "";
  const additionalMicIds = useMemo(() => selectedMicIds.slice(1), [selectedMicIds]);

  const setSelectedDeviceId = useCallback((value: string) => {
    micSelectionTouchedRef.current = true;
    setSelectedMicIds(value ? [value] : []);
    setUseDefaultMic(Boolean(value));
  }, []);

  const devicesRef = useRef<AudioInputDeviceOption[]>(devices);
  devicesRef.current = devices;
  const activeSourcesRef = useRef<ActiveAudioSource[]>(activeSources);
  activeSourcesRef.current = activeSources;
  const selectedMicIdsRef = useRef<string[]>(selectedMicIds);
  selectedMicIdsRef.current = selectedMicIds;
  const useDefaultMicRef = useRef<boolean>(useDefaultMic);
  useDefaultMicRef.current = useDefaultMic;
  const stagedTabSourcesRef = useRef<StagedTabSource[]>(stagedTabSources);
  stagedTabSourcesRef.current = stagedTabSources;
  const captureTabOnStartRef = useRef<boolean>(captureTabOnStart);
  captureTabOnStartRef.current = captureTabOnStart;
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

  const nextSourceId = useCallback((prefix: string) => {
    sourceSeqRef.current += 1;
    return `${prefix}-${sourceSeqRef.current}`;
  }, []);

  const resolveDeviceLabel = useCallback((deviceId: string | undefined) => {
    if (!deviceId) return "既定のマイク";
    return devicesRef.current.find((item) => item.deviceId === deviceId)?.label ?? "マイク";
  }, []);

  const stopAllPipelines = useCallback(async () => {
    const primary = pipelineRef.current;
    const secondary = secondaryPipelineRef.current;
    pipelineRef.current = null;
    secondaryPipelineRef.current = null;
    setActiveSources([]);
    setPendingSplitTabTarget(null);
    levelARef.current = 0;
    levelBRef.current = 0;
    await Promise.all([
      primary ? primary.stop() : Promise.resolve(),
      secondary ? secondary.stop() : Promise.resolve(),
    ]);
  }, []);

  const stopClientsOnly = useCallback(() => {
    dualManager.stop();
    primaryClient.stop();
    secondaryClient.stop();
    vadGate.reset();
    secondaryVadGate.reset();
    setVadSpeaking(false);
    setActiveDirection("both");
  }, [dualManager, primaryClient, secondaryClient, secondaryVadGate, vadGate]);

  const stopSessionInternal = useCallback(
    async (nextNotice?: SessionNotice | null) => {
      manualPausedRef.current = false;
      autoPausedRef.current = false;
      resumingFromAutoPauseRef.current = false;
      await stopAllPipelines();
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
    [stopAllPipelines, stopClientsOnly],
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
      setSelectedMicIds((current) => {
        const filtered = current.filter((id) => list.some((device) => device.deviceId === id));
        if (filtered.length > 0) {
          return filtered;
        }
        if (!micSelectionTouchedRef.current && useDefaultMicRef.current && list[0]) {
          return [list[0].deviceId];
        }
        return [];
      });

      const disconnectedMics = activeSourcesRef.current.filter(
        (src) =>
          src.kind === "mic" &&
          src.deviceId &&
          !list.some((device) => device.deviceId === src.deviceId),
      );
      if (disconnectedMics.length > 0 && (pipelineRef.current || secondaryPipelineRef.current)) {
        for (const disconnected of disconnectedMics) {
          if (disconnected.direction === "toB") {
            secondaryPipelineRef.current?.removeStream(disconnected.id);
          } else {
            pipelineRef.current?.removeStream(disconnected.id);
          }
        }
        const remainingSources = activeSourcesRef.current.filter(
          (src) => !disconnectedMics.some((gone) => gone.id === src.id),
        );
        setActiveSources(remainingSources);
        if (remainingSources.length === 0) {
          void stopSessionInternal({
            tone: "warning",
            title: "選択中のマイクが切断されました",
            description: "マイクの接続を確認し、デバイスを再選択してから再開してください。",
            canRetry: true,
          });
        } else {
          setNotice({
            tone: "warning",
            title: "一部のマイクが切断されました",
            description: `残り ${remainingSources.length} 件の音声入力で翻訳を継続しています。`,
            canRetry: false,
          });
        }
      }
    } catch {}
  }, [resolveMediaDevices, stopSessionInternal]);

  const removeStagedTabSource = useCallback((id: string) => {
    const entry = stagedTabStreamsRef.current.get(id);
    if (entry) {
      entry.cleanupEnded();
      for (const track of entry.stream.getTracks()) {
        track.stop();
      }
      stagedTabStreamsRef.current.delete(id);
    }
    setStagedTabSources((current) => current.filter((item) => item.id !== id));
  }, []);

  const clearAllStagedTabs = useCallback(() => {
    for (const entry of stagedTabStreamsRef.current.values()) {
      entry.cleanupEnded();
      for (const track of entry.stream.getTracks()) {
        track.stop();
      }
    }
    stagedTabStreamsRef.current.clear();
    setStagedTabSources([]);
  }, []);

  const latestRefreshDevices = useLatest(refreshDevices);
  const latestCleanup = useLatest(() => {
    void stopSessionInternal(null);
    void stopLevelMonitor();
    void stopRoomShare();
    clearAllStagedTabs();
    transport.close();
  });

  useMountEffect(() => {
    void latestRefreshDevices.current();
    const unsubTransport = transport.subscribe((message) => {
      if (message.type === "sync-request") {
        transport.publish({
          type: "state-snapshot",
          state: trimSyncStateToByteBudget(latestSyncState.current),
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

  useValueChange(subtitleState.entries, () => {
    const current = subtitleState.entries;
    const prev = prevPublishedEntriesRef.current;
    prevPublishedEntriesRef.current = current;
    if (current.length === 0) {
      if (prev.length > 0) {
        publishToAllTransports({ type: "clear" });
      }
      return;
    }
    const prevById = new Map(prev.map((entry) => [entry.id, entry]));
    for (const entry of current) {
      if (prevById.get(entry.id) !== entry) {
        publishToAllTransports({ type: "subtitle-upsert", entry });
      }
    }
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
      bidirectional: sanitizeBidirectionalForShare(bidirectional),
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
        void stopAllPipelines();
        vadGate.reset();
        secondaryVadGate.reset();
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
    [secondaryVadGate, stopAllPipelines, vadGate],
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
        void stopAllPipelines();
        vadGate.reset();
        secondaryVadGate.reset();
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
    [secondaryVadGate, stopAllPipelines, vadGate],
  );

  const startActiveTranslationClients = useCallback(async () => {
    const systemInstruction = contextValidation.systemInstruction;
    setAppliedContextSnapshot(systemInstruction);
    const customVocabulary =
      contextValidation.customVocabulary.length > 0
        ? contextValidation.customVocabulary
        : undefined;

    if (bidirectionalRef.current.mode === "bidirectional") {
      const isSplit = bidirectionalRef.current.inputRouting === "split";
      await dualManager.start({
        languageA: bidirectionalRef.current.languageA,
        languageB: bidirectionalRef.current.languageB,
        autoPauseOppositeDirection: isSplit
          ? false
          : bidirectionalRef.current.autoPauseOppositeDirection,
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
    if (!pipelineRef.current && !secondaryPipelineRef.current) {
      await startSessionRef.current();
      return;
    }
    manualPausedRef.current = false;
    autoPausedRef.current = false;
    resumingFromAutoPauseRef.current = false;
    vadGate.reset();
    secondaryVadGate.reset();
    setNotice(null);
    setConnectionStatus("connecting");
    setStatusDetail(undefined);
    await startActiveTranslationClients();
  }, [
    contextValidation.isOverLimit,
    contextValidation.maxChars,
    options.canOperate,
    secondaryVadGate,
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

  const buildPipelineCallbacks = useCallback(
    (direction: "shared" | "toA" | "toB") => ({
      onPcmChunk: (base64Pcm: string, rmsLevel?: number) => {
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

        const gate = direction === "toB" ? secondaryVadGate : vadGate;
        const result = gate.processChunk(base64Pcm, effectiveRms);
        setVadSpeaking(result.isSpeaking);

        const isDual = bidirectionalRef.current.mode === "bidirectional";
        for (const chunk of result.chunksToSend) {
          let sessions = 1;
          if (direction === "toA") {
            sessions = dualManager.sendAudioChunkTo("toA", chunk);
          } else if (direction === "toB") {
            sessions = dualManager.sendAudioChunkTo("toB", chunk);
          } else if (isDual) {
            sessions = dualManager.sendAudioChunk(chunk);
          } else {
            primaryClient.sendAudioChunk(chunk);
          }
          usageRef.current.sentAudioMs += base64PcmDurationMs(chunk) * sessions;
        }

        if (result.sendAudioStreamEnd) {
          if (direction === "toA") {
            dualManager.sendAudioStreamEndTo("toA");
          } else if (direction === "toB") {
            dualManager.sendAudioStreamEndTo("toB");
          } else if (isDual) {
            dualManager.sendAudioStreamEnd();
            dualManager.onSilence(gate.getRecentChunks());
          } else {
            primaryClient.sendAudioStreamEnd?.();
          }
        }

        if (result.shouldAutoPause) {
          pauseSessionInternal(true);
        }
      },
      onLevel: (level: number) => {
        if (direction === "toB") {
          levelBRef.current = level;
        } else {
          levelARef.current = level;
        }
        setInputLevel(Math.max(levelARef.current, levelBRef.current));
      },
      onSourceEnded: (sourceId: string) => {
        const remainingList = activeSourcesRef.current.filter((item) => item.id !== sourceId);
        setActiveSources(remainingList);
        if (remainingList.length > 0) {
          setNotice({
            tone: "warning",
            title: "一部の音声入力が停止されました",
            description: `残り ${remainingList.length} 件の音声入力で翻訳を継続しています。`,
            canRetry: false,
          });
        }
      },
      onTrackEnded: () => {
        const totalRemaining =
          (pipelineRef.current?.getSourceIds().length ?? 0) +
          (secondaryPipelineRef.current?.getSourceIds().length ?? 0);
        if (totalRemaining > 0) {
          return;
        }
        const isMic = activeSourceRef.current === "mic";
        void stopSessionInternal({
          tone: "warning",
          title: isMic ? "選択中のマイクが切断されました" : "音声共有がすべて停止されました",
          description: isMic
            ? "マイクの再接続またはデバイス再選択を行ってください。"
            : "すべての音声入力が停止されたため、翻訳セッションを終了しました。",
          canRetry: true,
        });
      },
    }),
    [
      dualManager,
      pauseSessionInternal,
      primaryClient,
      secondaryVadGate,
      stopSessionInternal,
      vadGate,
    ],
  );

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
    usageRef.current = { ...EMPTY_USAGE_STATS };
    usageTickAtRef.current = null;
    setUsageStats(EMPTY_USAGE_STATS);
    setNotice(null);

    const mediaDevices = resolveMediaDevices();
    const workletUrl = options.workletUrl ?? "/audio-processor.worklet.js";
    const isSplitBidirectional =
      bidirectionalRef.current.mode === "bidirectional" &&
      bidirectionalRef.current.inputRouting === "split";

    if (isSplitBidirectional) {
      const cfgA = bidirectionalRef.current.inputToA ?? { source: "mic", deviceId: "" };
      const cfgB = bidirectionalRef.current.inputToB ?? { source: "mic", deviceId: "" };
      const bothTabs = cfgA.source === "tab" && cfgB.source === "tab";
      activeSourceRef.current = cfgA.source;

      let streamA: MediaStream | null = null;
      let streamB: MediaStream | null = null;
      let idA = "";
      let idB = "";
      let labelA = "";
      let labelB = "";
      let devIdA: string | undefined;
      let devIdB: string | undefined;

      try {
        if (bothTabs) {
          streamA = await captureTabAudio(mediaDevices);
          idA = nextSourceId("tab");
          labelA = "タブ音声 (方向A)";
        } else if (cfgA.source === "tab") {
          streamA = await captureTabAudio(mediaDevices);
          idA = nextSourceId("tab");
          labelA = "タブ音声";
          devIdB = cfgB.deviceId || devicesRef.current[0]?.deviceId || undefined;
          streamB = await captureMicrophone(devIdB, mediaDevices);
          idB = nextSourceId("mic");
          labelB = resolveDeviceLabel(devIdB);
        } else if (cfgB.source === "tab") {
          streamB = await captureTabAudio(mediaDevices);
          idB = nextSourceId("tab");
          labelB = "タブ音声";
          devIdA = cfgA.deviceId || devicesRef.current[0]?.deviceId || undefined;
          streamA = await captureMicrophone(devIdA, mediaDevices);
          idA = nextSourceId("mic");
          labelA = resolveDeviceLabel(devIdA);
        } else {
          devIdA =
            cfgA.deviceId || selectedDeviceId || devicesRef.current[0]?.deviceId || undefined;
          devIdB =
            cfgB.deviceId ||
            devicesRef.current.find((item) => item.deviceId !== devIdA)?.deviceId ||
            devicesRef.current[0]?.deviceId ||
            undefined;
          streamA = await captureMicrophone(devIdA, mediaDevices);
          idA = nextSourceId("mic");
          labelA = resolveDeviceLabel(devIdA);
          streamB = await captureMicrophone(devIdB, mediaDevices);
          idB = nextSourceId("mic");
          labelB = resolveDeviceLabel(devIdB);
        }
        void refreshDevices();
      } catch (error) {
        for (const track of [...(streamA?.getTracks() ?? []), ...(streamB?.getTracks() ?? [])]) {
          track.stop();
        }
        const description =
          error instanceof AudioCaptureError ? error.message : "音声入力の開始に失敗しました。";
        setConnectionStatus("idle");
        setNotice({
          tone: "danger",
          title:
            cfgA.source === "tab" || cfgB.source === "tab"
              ? "音声入力を取得できません"
              : "マイク音声を取得できません",
          description,
          canRetry: true,
        });
        return;
      }

      const activeList: ActiveAudioSource[] = [];
      try {
        if (streamA) {
          pipelineRef.current = await startAudioWorkletPipeline(
            [{ id: idA, stream: streamA }],
            workletUrl,
            buildPipelineCallbacks("toA"),
          );
          activeList.push({
            id: idA,
            kind: cfgA.source,
            label: labelA,
            ...(devIdA ? { deviceId: devIdA } : {}),
            direction: "toA",
          });
        }
        if (streamB) {
          secondaryPipelineRef.current = await startAudioWorkletPipeline(
            [{ id: idB, stream: streamB }],
            workletUrl,
            buildPipelineCallbacks("toB"),
          );
          activeList.push({
            id: idB,
            kind: cfgB.source,
            label: labelB,
            ...(devIdB ? { deviceId: devIdB } : {}),
            direction: "toB",
          });
        }
        setActiveSources(activeList);
        if (bothTabs) {
          setPendingSplitTabTarget("toB");
          setNotice({
            tone: "info",
            title: "1つ目のタブ音声を接続しました",
            description:
              "ブラウザ仕様により、2つ目のタブ選択は上部の接続ボタンを押して許可してください。",
            canRetry: false,
          });
        }
      } catch (error) {
        for (const track of [...(streamA?.getTracks() ?? []), ...(streamB?.getTracks() ?? [])]) {
          track.stop();
        }
        await stopAllPipelines();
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
      return;
    }

    const stagedEntries = stagedTabSourcesRef.current;
    const shouldCaptureTabNow = stagedEntries.length === 0 && captureTabOnStartRef.current;
    const micIdsToCapture: Array<string | undefined> =
      devicesRef.current.length > 0
        ? selectedMicIdsRef.current
        : useDefaultMicRef.current
          ? [undefined]
          : [];

    if (stagedEntries.length === 0 && !shouldCaptureTabNow && micIdsToCapture.length === 0) {
      setConnectionStatus("idle");
      setNotice({
        tone: "warning",
        title: "音声入力が選択されていません",
        description: "左上のメニューからマイクまたはタブ音声を選択してから開始してください。",
        canRetry: false,
      });
      return;
    }

    activeSourceRef.current = stagedEntries.length > 0 || shouldCaptureTabNow ? "tab" : "mic";
    const namedStreams: NamedMediaStream[] = [];
    const activeList: ActiveAudioSource[] = [];

    if (shouldCaptureTabNow) {
      try {
        const tabStream = await captureTabAudio(mediaDevices);
        const tabId = nextSourceId("tab");
        namedStreams.push({ id: tabId, stream: tabStream });
        activeList.push({
          id: tabId,
          kind: "tab",
          label: "タブ音声 1",
          direction: "shared",
        });
      } catch (error) {
        const description =
          error instanceof AudioCaptureError ? error.message : "音声入力の開始に失敗しました。";
        setConnectionStatus("idle");
        setNotice({
          tone: "danger",
          title: "他タブ音声を取得できません",
          description,
          canRetry: true,
        });
        return;
      }
    }

    const failedMics: string[] = [];
    let firstMicError: unknown = null;
    for (const micId of micIdsToCapture) {
      try {
        const micStream = await captureMicrophone(micId, mediaDevices);
        const sourceId = nextSourceId("mic");
        namedStreams.push({ id: sourceId, stream: micStream });
        activeList.push({
          id: sourceId,
          kind: "mic",
          label: resolveDeviceLabel(micId),
          ...(micId ? { deviceId: micId } : {}),
          direction: "shared",
        });
      } catch (error) {
        if (!firstMicError) firstMicError = error;
        failedMics.push(resolveDeviceLabel(micId));
      }
    }
    void refreshDevices();

    if (namedStreams.length === 0 && stagedEntries.length === 0) {
      const description =
        firstMicError instanceof AudioCaptureError
          ? firstMicError.message
          : "音声入力の開始に失敗しました。";
      setConnectionStatus("idle");
      setNotice({
        tone: "danger",
        title: "マイク音声を取得できません",
        description,
        canRetry: true,
      });
      return;
    }

    for (const staged of stagedEntries) {
      const entry = stagedTabStreamsRef.current.get(staged.id);
      if (!entry) continue;
      entry.cleanupEnded();
      stagedTabStreamsRef.current.delete(staged.id);
      namedStreams.push({ id: staged.id, stream: entry.stream });
      activeList.push({
        id: staged.id,
        kind: "tab",
        label: staged.label,
        direction: "shared",
      });
    }
    if (stagedEntries.length > 0) {
      setStagedTabSources([]);
      setCaptureTabOnStart(false);
    }

    try {
      pipelineRef.current = await startAudioWorkletPipeline(
        namedStreams,
        workletUrl,
        buildPipelineCallbacks("shared"),
      );
      setActiveSources(activeList);
      if (failedMics.length > 0) {
        setNotice({
          tone: "warning",
          title: "一部のマイクを開始できませんでした",
          description: `${failedMics.join("・")} を除いた ${activeList.length} 件の入力で翻訳を開始しました。`,
          canRetry: false,
        });
      }
    } catch (error) {
      for (const item of namedStreams) {
        for (const track of item.stream.getTracks()) {
          track.stop();
        }
      }
      setActiveSources([]);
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
    buildPipelineCallbacks,
    contextValidation.isOverLimit,
    contextValidation.maxChars,
    nextSourceId,
    options.canOperate,
    options.workletUrl,
    refreshDevices,
    resolveDeviceLabel,
    resolveMediaDevices,
    selectedDeviceId,
    startActiveTranslationClients,
    stopAllPipelines,
    stopLevelMonitor,
    stopSessionInternal,
  ]);

  const updateAudioSource = useCallback((next: AudioSourceType) => {
    setAudioSource(next);
    setCaptureTabOnStart(next === "tab");
  }, []);

  const toggleDefaultMic = useCallback((enabled: boolean) => {
    micSelectionTouchedRef.current = true;
    setUseDefaultMic(enabled);
    if (!enabled) {
      setSelectedMicIds([]);
    }
  }, []);

  const stageTabSource = useCallback(async () => {
    if (!options.canOperate) return;
    const mediaDevices = resolveMediaDevices();
    try {
      const stream = await captureTabAudio(mediaDevices);
      const id = nextSourceId("staged-tab");
      stagedTabSeqRef.current += 1;
      const label = `タブ音声 ${stagedTabSeqRef.current}`;
      const audioTracks = stream.getAudioTracks();
      const onEnded = () => {
        removeStagedTabSource(id);
      };
      for (const track of audioTracks) {
        track.addEventListener("ended", onEnded, { once: true });
      }
      const cleanupEnded = () => {
        for (const track of audioTracks) {
          track.removeEventListener("ended", onEnded);
        }
      };
      stagedTabStreamsRef.current.set(id, { stream, cleanupEnded });
      setStagedTabSources((current) => [...current, { id, label }]);
      setCaptureTabOnStart(false);
      setNotice(null);
    } catch (error) {
      const description =
        error instanceof AudioCaptureError
          ? error.message
          : "他タブ音声の取得を開始できませんでした。";
      setNotice({
        tone: "danger",
        title: "他タブ音声を取得できません",
        description,
        canRetry: false,
      });
    }
  }, [nextSourceId, options.canOperate, removeStagedTabSource, resolveMediaDevices]);

  const toggleAdditionalMic = useCallback((deviceId: string) => {
    micSelectionTouchedRef.current = true;
    setSelectedMicIds((current) => {
      const next = current.includes(deviceId)
        ? current.filter((id) => id !== deviceId)
        : [...current, deviceId];
      setUseDefaultMic(next.length > 0);
      return next;
    });
  }, []);

  const addLiveMicSource = useCallback(
    async (deviceId: string, direction: "shared" | "toA" | "toB" = "shared") => {
      if (!options.canOperate) return;
      const mediaDevices = resolveMediaDevices();
      const workletUrl = options.workletUrl ?? "/audio-processor.worklet.js";
      try {
        const stream = await captureMicrophone(deviceId || undefined, mediaDevices);
        const sourceId = nextSourceId("mic");
        const entry: ActiveAudioSource = {
          id: sourceId,
          kind: "mic",
          label: resolveDeviceLabel(deviceId),
          ...(deviceId ? { deviceId } : {}),
          direction,
        };
        if (direction === "toB") {
          if (secondaryPipelineRef.current) {
            secondaryPipelineRef.current.addStream(sourceId, stream);
          } else {
            secondaryPipelineRef.current = await startAudioWorkletPipeline(
              [{ id: sourceId, stream }],
              workletUrl,
              buildPipelineCallbacks("toB"),
            );
          }
        } else if (pipelineRef.current) {
          pipelineRef.current.addStream(sourceId, stream);
        } else {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }
        setActiveSources((current) => [...current, entry]);
      } catch (error) {
        const description =
          error instanceof AudioCaptureError
            ? error.message
            : "追加のマイク音声を取得できませんでした。";
        setNotice({
          tone: "warning",
          title: "マイクを追加できませんでした",
          description,
          canRetry: false,
        });
      }
    },
    [
      buildPipelineCallbacks,
      nextSourceId,
      options.canOperate,
      options.workletUrl,
      resolveDeviceLabel,
      resolveMediaDevices,
    ],
  );

  const addLiveTabSource = useCallback(
    async (direction: "shared" | "toA" | "toB" = "shared") => {
      if (!options.canOperate) return;
      const mediaDevices = resolveMediaDevices();
      const workletUrl = options.workletUrl ?? "/audio-processor.worklet.js";
      try {
        const stream = await captureTabAudio(mediaDevices);
        const tabIndex = activeSourcesRef.current.filter((item) => item.kind === "tab").length + 1;
        const sourceId = nextSourceId("tab");
        const entry: ActiveAudioSource = {
          id: sourceId,
          kind: "tab",
          label: direction === "toB" ? "タブ音声 (方向B)" : `タブ音声 ${tabIndex}`,
          direction,
        };
        if (direction === "toB") {
          if (secondaryPipelineRef.current) {
            secondaryPipelineRef.current.addStream(sourceId, stream);
          } else {
            secondaryPipelineRef.current = await startAudioWorkletPipeline(
              [{ id: sourceId, stream }],
              workletUrl,
              buildPipelineCallbacks("toB"),
            );
          }
          setPendingSplitTabTarget(null);
          setNotice(null);
        } else if (pipelineRef.current) {
          pipelineRef.current.addStream(sourceId, stream);
        } else {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }
        setActiveSources((current) => [...current, entry]);
      } catch (error) {
        const description =
          error instanceof AudioCaptureError
            ? error.message
            : "追加の他タブ音声を取得できませんでした。";
        setNotice({
          tone: "warning",
          title: "他タブ音声を追加できませんでした",
          description,
          canRetry: false,
        });
      }
    },
    [
      buildPipelineCallbacks,
      nextSourceId,
      options.canOperate,
      options.workletUrl,
      resolveMediaDevices,
    ],
  );

  const removeLiveSource = useCallback(
    (sourceId: string) => {
      const target = activeSourcesRef.current.find((item) => item.id === sourceId);
      if (!target) return;
      if (activeSourcesRef.current.length <= 1) {
        void stopSessionInternal(null);
        return;
      }
      if (target.direction === "toB") {
        secondaryPipelineRef.current?.removeStream(sourceId);
      } else {
        pipelineRef.current?.removeStream(sourceId);
      }
      setActiveSources((current) => current.filter((item) => item.id !== sourceId));
    },
    [stopSessionInternal],
  );

  const toggleMicSelection = useCallback(
    (deviceId: string) => {
      if (pipelineRef.current || secondaryPipelineRef.current) {
        const activeMatch = activeSourcesRef.current.find(
          (item) => item.kind === "mic" && item.deviceId === deviceId && item.direction !== "toB",
        );
        if (activeMatch) {
          removeLiveSource(activeMatch.id);
        } else {
          void addLiveMicSource(deviceId, "shared");
        }
        return;
      }
      toggleAdditionalMic(deviceId);
    },
    [addLiveMicSource, removeLiveSource, toggleAdditionalMic],
  );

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
        bidirectional: sanitizeBidirectionalForShare(next),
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
        bidirectional: sanitizeBidirectionalForShare(bidirectional),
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
      const initialShareSnapshot = trimSyncStateToByteBudget(latestSyncState.current);
      const response = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot: initialShareSnapshot }),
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
          onSyncRequest: () => trimSyncStateToByteBudget(latestSyncState.current),
          onError: (code) => {
            const errorMessage =
              code === "payload-too-large"
                ? "送信データサイズが上限を超えたため同期できませんでした。"
                : "共有ルームとの通信でエラーが発生しました。";
            setRoomShare((current) => ({ ...current, error: errorMessage }));
          },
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
      publisher.start(initialShareSnapshot);
    } catch (error) {
      setRoomShare({
        ...INITIAL_ROOM_SHARE_STATE,
        error: error instanceof Error ? error.message : "別端末共有の開始に失敗しました。",
      });
    }
  }, [latestSyncState, options.canOperate, stopRoomShare]);

  return {
    hydrated,
    usageStats,
    audioSource,
    setAudioSource: updateAudioSource,
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    selectedMicIds,
    useDefaultMic,
    toggleMicSelection,
    toggleDefaultMic,
    stagedTabSources,
    captureTabOnStart,
    setCaptureTabOnStart,
    stageTabSource,
    removeStagedTabSource,
    additionalMicIds,
    toggleAdditionalMic,
    activeSources,
    pendingSplitTabTarget,
    addLiveMicSource,
    addLiveTabSource,
    removeLiveSource,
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
