import { describe, expect, it, vi } from "vitest";
import {
  AudioCaptureError,
  type MediaDevicesLike,
  captureMicrophone,
  captureTabAudio,
  listAudioInputDevices,
  startAudioWorkletPipeline,
} from "./capture";

describe("audio capture", () => {
  it("lists only audioinput devices and assigns fallback labels when empty", async () => {
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn().mockResolvedValue([
        { kind: "videoinput", deviceId: "cam-1", label: "Camera" },
        { kind: "audioinput", deviceId: "mic-1", label: "Built-in Mic" },
        { kind: "audioinput", deviceId: "mic-2", label: "" },
        { kind: "audiooutput", deviceId: "spk-1", label: "Speaker" },
      ] as MediaDeviceInfo[]),
    };

    const result = await listAudioInputDevices(mediaDevices);
    expect(result).toEqual([
      { deviceId: "mic-1", label: "Built-in Mic" },
      { deviceId: "mic-2", label: "マイク 1" },
    ]);
  });

  it("ignores empty or whitespace deviceId entries and deduplicates repeated audioinput devices", async () => {
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn().mockResolvedValue([
        { kind: "audioinput", deviceId: "", label: "" },
        { kind: "audioinput", deviceId: "   ", label: "Unnamed" },
        { kind: "audioinput", deviceId: "mic-1", label: "Built-in Mic" },
        { kind: "audioinput", deviceId: "mic-1", label: "Built-in Mic Duplicate" },
        { kind: "audioinput", deviceId: "mic-2", label: "" },
      ] as MediaDeviceInfo[]),
    };

    const result = await listAudioInputDevices(mediaDevices);
    expect(result).toEqual([
      { deviceId: "mic-1", label: "Built-in Mic" },
      { deviceId: "mic-2", label: "マイク 1" },
    ]);
  });

  it("T-01: requests exact deviceId when capturing the second microphone", async () => {
    const fakeStream = {} as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    const mediaDevices: MediaDevicesLike = { getUserMedia };

    const stream = await captureMicrophone("mic-2", mediaDevices);
    expect(stream).toBe(fakeStream);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        deviceId: { exact: "mic-2" },
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
  });

  it("T-04: maps NotAllowedError to mic-permission-denied error", async () => {
    const denied = new Error("Permission denied");
    denied.name = "NotAllowedError";
    const mediaDevices: MediaDevicesLike = {
      getUserMedia: vi.fn().mockRejectedValue(denied),
    };

    await expect(captureMicrophone("mic-1", mediaDevices)).rejects.toMatchObject({
      name: "AudioCaptureError",
      code: "mic-permission-denied",
    });
  });

  it("T-02: stops video tracks immediately and keeps audio tracks on tab capture", async () => {
    const originalMediaStream = globalThis.MediaStream;
    class MockMediaStream {
      constructor(private readonly tracks: unknown[]) {}
      getTracks() {
        return this.tracks;
      }
    }
    vi.stubGlobal("MediaStream", MockMediaStream);

    try {
      const stopVideo = vi.fn();
      const stopAudio = vi.fn();
      const videoTrack = { kind: "video", stop: stopVideo };
      const audioTrack = { kind: "audio", stop: stopAudio };
      const fakeDisplayStream = {
        getVideoTracks: () => [videoTrack],
        getAudioTracks: () => [audioTrack],
      } as unknown as MediaStream;

      const mediaDevices: MediaDevicesLike = {
        getDisplayMedia: vi.fn().mockResolvedValue(fakeDisplayStream),
      };

      const result = await captureTabAudio(mediaDevices);
      expect(stopVideo).toHaveBeenCalledTimes(1);
      expect(stopAudio).not.toHaveBeenCalled();
      expect((result as unknown as MockMediaStream).getTracks()).toEqual([audioTrack]);
    } finally {
      vi.stubGlobal("MediaStream", originalMediaStream);
    }
  });

  it("T-03: disposes video tracks and throws tab-audio-missing when audio track is absent", async () => {
    const stopVideo = vi.fn();
    const videoTrack = { kind: "video", stop: stopVideo };
    const fakeDisplayStream = {
      getVideoTracks: () => [videoTrack],
      getAudioTracks: () => [],
    } as unknown as MediaStream;

    const mediaDevices: MediaDevicesLike = {
      getDisplayMedia: vi.fn().mockResolvedValue(fakeDisplayStream),
    };

    let caught: unknown;
    try {
      await captureTabAudio(mediaDevices);
    } catch (error) {
      caught = error;
    }

    expect(stopVideo).toHaveBeenCalledTimes(1);
    expect(caught).toBeInstanceOf(AudioCaptureError);
    expect((caught as AudioCaptureError).code).toBe("tab-audio-missing");
    expect((caught as AudioCaptureError).message).toContain("タブの音声も共有する");
  });

  it("mixes multiple streams dynamically and distinguishes partial vs final source ending", async () => {
    const createdSources: Array<{
      connect: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];
    class MockAudioContext {
      state = "running";
      audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) };
      createMediaStreamSource() {
        const node = { connect: vi.fn(), disconnect: vi.fn() };
        createdSources.push(node);
        return node;
      }
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockResolvedValue(undefined);
    }
    class MockWorkletNode {
      port = { onmessage: null as ((event: MessageEvent) => void) | null };
      disconnect = vi.fn();
    }

    const makeTrack = () => {
      const listeners = new Set<() => void>();
      return {
        kind: "audio",
        stop: vi.fn(),
        addEventListener: (_type: string, cb: () => void) => listeners.add(cb),
        removeEventListener: (_type: string, cb: () => void) => listeners.delete(cb),
        triggerEnded: () => {
          for (const cb of [...listeners]) cb();
        },
      };
    };
    const wrapStream = (track: ReturnType<typeof makeTrack>) =>
      ({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      }) as unknown as MediaStream;

    vi.stubGlobal("window", { AudioContext: MockAudioContext });
    vi.stubGlobal("AudioWorkletNode", MockWorkletNode);

    try {
      const t1 = makeTrack();
      const t2 = makeTrack();
      const t3 = makeTrack();
      const onSourceEnded = vi.fn();
      const onTrackEnded = vi.fn();

      const pipeline = await startAudioWorkletPipeline(
        [
          { id: "mic-1", stream: wrapStream(t1) },
          { id: "tab-1", stream: wrapStream(t2) },
        ],
        "/audio-processor.worklet.js",
        {
          onPcmChunk: vi.fn(),
          onLevel: vi.fn(),
          onTrackEnded,
          onSourceEnded,
        },
      );

      expect(createdSources).toHaveLength(2);
      expect(pipeline.getSourceIds()).toEqual(["mic-1", "tab-1"]);

      pipeline.addStream("mic-2", wrapStream(t3));
      expect(createdSources).toHaveLength(3);
      expect(pipeline.getSourceIds()).toEqual(["mic-1", "tab-1", "mic-2"]);

      t2.triggerEnded();
      expect(onSourceEnded).toHaveBeenCalledWith("tab-1", 2);
      expect(onTrackEnded).not.toHaveBeenCalled();

      pipeline.removeStream("mic-2");
      expect(t3.stop).toHaveBeenCalledTimes(1);
      expect(pipeline.getSourceIds()).toEqual(["mic-1"]);

      t1.triggerEnded();
      expect(onSourceEnded).toHaveBeenCalledWith("mic-1", 0);
      expect(onTrackEnded).toHaveBeenCalledTimes(1);

      await pipeline.stop();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
