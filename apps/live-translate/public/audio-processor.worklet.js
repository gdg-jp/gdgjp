const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLE_COUNT = 1600;

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferedSamples = new Int16Array(CHUNK_SAMPLE_COUNT);
    this.bufferedCount = 0;
    this.resampleCarry = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const frameCount = input[0].length;
    if (frameCount === 0) {
      return true;
    }

    const mono = new Float32Array(frameCount);
    const channelCount = input.length;
    for (let ch = 0; ch < channelCount; ch += 1) {
      const channelData = input[ch];
      for (let i = 0; i < frameCount; i += 1) {
        mono[i] += channelData[i] / channelCount;
      }
    }

    let sumSquares = 0;
    for (let i = 0; i < frameCount; i += 1) {
      sumSquares += mono[i] * mono[i];
    }
    const rmsLevel = Math.min(1, Math.sqrt(sumSquares / frameCount) * 4);

    if (sampleRate === TARGET_SAMPLE_RATE) {
      for (let i = 0; i < frameCount; i += 1) {
        this.pushSample(mono[i], rmsLevel);
      }
      return true;
    }

    const step = sampleRate / TARGET_SAMPLE_RATE;
    let position = this.resampleCarry;
    while (position < frameCount) {
      const lower = Math.floor(position);
      const upper = Math.min(lower + 1, frameCount - 1);
      const fraction = position - lower;
      const sample = mono[lower] + (mono[upper] - mono[lower]) * fraction;
      this.pushSample(sample, rmsLevel);
      position += step;
    }
    this.resampleCarry = position - frameCount;

    return true;
  }

  pushSample(sample, rmsLevel) {
    const clamped = Math.max(-1, Math.min(1, sample));
    this.bufferedSamples[this.bufferedCount] =
      clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    this.bufferedCount += 1;

    if (this.bufferedCount >= CHUNK_SAMPLE_COUNT) {
      const chunk = this.bufferedSamples.slice(0, CHUNK_SAMPLE_COUNT);
      this.port.postMessage(
        {
          pcmBuffer: chunk.buffer,
          rmsLevel,
        },
        [chunk.buffer],
      );
      this.bufferedCount = 0;
    }
  }
}

registerProcessor("pcm-capture-processor", PcmCaptureProcessor);
