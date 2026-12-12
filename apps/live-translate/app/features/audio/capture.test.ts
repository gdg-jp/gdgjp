import { describe, expect, it, vi } from "vitest";
import {
  AudioCaptureError,
  type MediaDevicesLike,
  captureMicrophone,
  captureTabAudio,
  listAudioInputDevices,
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
});
