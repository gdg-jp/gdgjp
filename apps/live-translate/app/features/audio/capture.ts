import { pcmBufferToBase64 } from "./pcm";

export interface AudioInputDeviceOption {
  deviceId: string;
  label: string;
}

export type AudioCaptureErrorCode =
  | "unsupported-browser"
  | "mic-permission-denied"
  | "mic-not-found"
  | "mic-capture-failed"
  | "tab-audio-missing"
  | "tab-capture-cancelled"
  | "worklet-failed";

export class AudioCaptureError extends Error {
  constructor(
    public readonly code: AudioCaptureErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AudioCaptureError";
  }
}

export interface MediaDevicesLike {
  enumerateDevices?: () => Promise<MediaDeviceInfo[]>;
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  getDisplayMedia?: (options?: DisplayMediaStreamOptions) => Promise<MediaStream>;
}

export interface NamedMediaStream {
  id: string;
  stream: MediaStream;
}

export interface ActiveAudioSource {
  id: string;
  kind: "mic" | "tab";
  label: string;
  deviceId?: string;
  direction?: "shared" | "toA" | "toB";
}

export interface AudioWorkletPipelineHandle {
  addStream: (sourceId: string, stream: MediaStream) => void;
  removeStream: (sourceId: string) => void;
  getSourceIds: () => string[];
  stop: () => Promise<void>;
}

export interface AudioWorkletPipelineCallbacks {
  onPcmChunk: (base64Pcm: string, rmsLevel?: number) => void;
  onLevel: (level: number) => void;
  onTrackEnded: () => void;
  onSourceEnded?: (sourceId: string, remainingSourceCount: number) => void;
}

export function isTabAudioCaptureSupported(mediaDevices?: MediaDevicesLike | null): boolean {
  return typeof mediaDevices?.getDisplayMedia === "function";
}

export function isMicrophoneCaptureSupported(mediaDevices?: MediaDevicesLike | null): boolean {
  return typeof mediaDevices?.getUserMedia === "function";
}

export async function listAudioInputDevices(
  mediaDevices?: MediaDevicesLike | null,
): Promise<AudioInputDeviceOption[]> {
  if (typeof mediaDevices?.enumerateDevices !== "function") {
    return [];
  }
  const devices = await mediaDevices.enumerateDevices();
  const seenIds = new Set<string>();
  const result: AudioInputDeviceOption[] = [];
  let unnamedIndex = 1;

  for (const device of devices) {
    if (device.kind !== "audioinput") continue;
    if (device.deviceId.trim().length === 0) continue;
    if (seenIds.has(device.deviceId)) continue;
    seenIds.add(device.deviceId);

    const label = device.label.trim();
    if (label.length > 0) {
      result.push({ deviceId: device.deviceId, label });
    } else {
      result.push({ deviceId: device.deviceId, label: `マイク ${unnamedIndex}` });
      unnamedIndex += 1;
    }
  }

  return result;
}

export async function captureMicrophone(
  deviceId: string | undefined,
  mediaDevices?: MediaDevicesLike | null,
): Promise<MediaStream> {
  if (typeof mediaDevices?.getUserMedia !== "function") {
    throw new AudioCaptureError(
      "unsupported-browser",
      "このブラウザはマイク入力に対応していません。デスクトップ版 Chrome / Edge をご利用ください。",
    );
  }
  const audioConstraints: MediaTrackConstraints = deviceId
    ? {
        deviceId: { exact: deviceId },
        echoCancellation: true,
        noiseSuppression: true,
      }
    : {
        echoCancellation: true,
        noiseSuppression: true,
      };

  try {
    return await mediaDevices.getUserMedia({ audio: audioConstraints });
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "";
    if (errorName === "NotAllowedError" || errorName === "PermissionDeniedError") {
      throw new AudioCaptureError(
        "mic-permission-denied",
        "マイクの使用が許可されませんでした。ブラウザのアドレスバー左側のサイト設定からマイクを許可してください。",
      );
    }
    if (errorName === "NotFoundError" || errorName === "OverconstrainedError") {
      throw new AudioCaptureError(
        "mic-not-found",
        "選択されたマイクデバイスが見つかりません。接続を確認して再選択してください。",
      );
    }
    throw new AudioCaptureError(
      "mic-capture-failed",
      "マイク音声の取得に失敗しました。他のアプリが占有していないか確認してください。",
    );
  }
}

export async function captureTabAudio(
  mediaDevices?: MediaDevicesLike | null,
): Promise<MediaStream> {
  if (typeof mediaDevices?.getDisplayMedia !== "function") {
    throw new AudioCaptureError(
      "unsupported-browser",
      "このブラウザは他タブ音声の取得に対応していません。デスクトップ版 Chrome / Edge をご利用ください。",
    );
  }

  let stream: MediaStream;
  try {
    stream = await mediaDevices.getDisplayMedia({ video: true, audio: true });
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "";
    if (errorName === "NotAllowedError" || errorName === "AbortError") {
      throw new AudioCaptureError(
        "tab-capture-cancelled",
        "タブ共有がキャンセルされました。もう一度共有するタブを選択してください。",
      );
    }
    throw new AudioCaptureError(
      "tab-capture-cancelled",
      "他タブ音声の取得を開始できませんでした。推奨ブラウザ（デスクトップ版 Chrome / Edge）でお試しください。",
    );
  }

  for (const videoTrack of stream.getVideoTracks()) {
    videoTrack.stop();
  }

  const audioTracks = stream.getAudioTracks();
  if (audioTracks.length === 0) {
    throw new AudioCaptureError(
      "tab-audio-missing",
      "タブの音声が共有されていません。『タブの音声も共有する』をオンにして再選択してください。",
    );
  }

  return new MediaStream(audioTracks);
}

interface AttachedStreamEntry {
  source: MediaStreamAudioSourceNode;
  tracks: MediaStreamTrack[];
  onEnded: () => void;
}

export async function startAudioWorkletPipeline(
  initialInput: MediaStream | NamedMediaStream[],
  workletUrl: string,
  callbacks: AudioWorkletPipelineCallbacks,
): Promise<AudioWorkletPipelineHandle> {
  const AudioContextClass = typeof window !== "undefined" ? window.AudioContext : undefined;
  if (!AudioContextClass) {
    throw new AudioCaptureError("unsupported-browser", "Web Audio API を利用できない環境です。");
  }

  const context = new AudioContextClass();
  let stopped = false;

  try {
    await context.audioWorklet.addModule(workletUrl);
  } catch {
    await context.close().catch(() => undefined);
    throw new AudioCaptureError(
      "worklet-failed",
      "音声処理モジュールの読み込みに失敗しました。ページを再読み込みしてください。",
    );
  }

  if (context.state === "suspended") {
    await context.resume();
  }

  const workletNode = new AudioWorkletNode(context, "pcm-capture-processor", {
    numberOfInputs: 1,
    numberOfOutputs: 0,
    channelCount: 1,
  });

  workletNode.port.onmessage = (
    event: MessageEvent<{ pcmBuffer?: ArrayBuffer; rmsLevel?: number }>,
  ) => {
    if (stopped) return;
    const { pcmBuffer, rmsLevel } = event.data ?? {};
    if (typeof rmsLevel === "number") {
      callbacks.onLevel(rmsLevel);
    }
    if (pcmBuffer instanceof ArrayBuffer) {
      callbacks.onPcmChunk(
        pcmBufferToBase64(pcmBuffer),
        typeof rmsLevel === "number" ? rmsLevel : undefined,
      );
    }
  };

  const attachedStreams = new Map<string, AttachedStreamEntry>();

  const detachStream = (sourceId: string) => {
    const existing = attachedStreams.get(sourceId);
    if (!existing) return;
    attachedStreams.delete(sourceId);
    for (const track of existing.tracks) {
      track.removeEventListener("ended", existing.onEnded);
      track.stop();
    }
    existing.source.disconnect();
  };

  const attachStream = (sourceId: string, mediaStream: MediaStream) => {
    if (stopped) {
      for (const track of mediaStream.getTracks()) {
        track.stop();
      }
      return;
    }
    if (attachedStreams.has(sourceId)) {
      detachStream(sourceId);
    }
    const source = context.createMediaStreamSource(mediaStream);
    source.connect(workletNode);
    const tracks = mediaStream.getAudioTracks();
    const onEnded = () => {
      if (stopped || !attachedStreams.has(sourceId)) return;
      detachStream(sourceId);
      const remaining = attachedStreams.size;
      callbacks.onSourceEnded?.(sourceId, remaining);
      if (remaining === 0) {
        callbacks.onTrackEnded();
      }
    };
    for (const track of tracks) {
      track.addEventListener("ended", onEnded, { once: true });
    }
    attachedStreams.set(sourceId, { source, tracks, onEnded });
  };

  const initialList: NamedMediaStream[] = Array.isArray(initialInput)
    ? initialInput
    : [{ id: "primary", stream: initialInput }];
  for (const item of initialList) {
    attachStream(item.id, item.stream);
  }

  return {
    addStream: (sourceId, stream) => {
      attachStream(sourceId, stream);
    },
    removeStream: (sourceId) => {
      detachStream(sourceId);
    },
    getSourceIds: () => Array.from(attachedStreams.keys()),
    stop: async () => {
      if (stopped) return;
      stopped = true;
      for (const sourceId of Array.from(attachedStreams.keys())) {
        detachStream(sourceId);
      }
      workletNode.port.onmessage = null;
      workletNode.disconnect();
      await context.close().catch(() => undefined);
    },
  };
}
