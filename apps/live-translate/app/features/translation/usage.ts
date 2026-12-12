import { TARGET_SAMPLE_RATE } from "~/features/audio/pcm";

const PCM_BYTES_PER_SECOND = TARGET_SAMPLE_RATE * 2;
const INPUT_USD_PER_MINUTE = 0.0053;
const OUTPUT_USD_PER_MINUTE = 0.0315;

export interface UsageStats {
  translatingMs: number;
  sentAudioMs: number;
}

export const EMPTY_USAGE_STATS: UsageStats = { translatingMs: 0, sentAudioMs: 0 };

export function base64PcmDurationMs(base64Pcm: string): number {
  const padding = base64Pcm.endsWith("==") ? 2 : base64Pcm.endsWith("=") ? 1 : 0;
  const bytes = Math.max(0, Math.floor((base64Pcm.length * 3) / 4) - padding);
  return (bytes / PCM_BYTES_PER_SECOND) * 1000;
}

export function estimatePaidTierUsd(sentAudioMs: number): number {
  const minutes = sentAudioMs / 60_000;
  return minutes * (INPUT_USD_PER_MINUTE + OUTPUT_USD_PER_MINUTE);
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(hours > 0 ? 2 : 1, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}
