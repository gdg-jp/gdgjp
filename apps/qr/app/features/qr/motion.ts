export class DampedSpring {
  private readonly undampedNaturalFreq: number;
  private readonly dampedNaturalFreq: number;
  private readonly dampingRatio: number;
  private readonly cache = new Map<number, number>();

  constructor(periodFrames = 60, dampingRatio = 0.63) {
    this.dampingRatio = dampingRatio;
    const stiffness = ((2 * Math.PI) / periodFrames) ** 2;
    this.undampedNaturalFreq = Math.sqrt(stiffness);
    this.dampedNaturalFreq =
      this.undampedNaturalFreq * Math.sqrt(Math.abs(1 - dampingRatio * dampingRatio));
  }

  positionAtMs(elapsedMs: number): number {
    if (elapsedMs <= 0) return 0;
    if (elapsedMs > 1500) return 1;
    const frame = Math.floor(elapsedMs / 16);
    const cached = this.cache.get(frame);
    if (cached !== undefined) return cached;

    const decay = this.undampedNaturalFreq * this.dampingRatio;
    const wd = this.dampedNaturalFreq;
    const phaseCoeff = -decay / wd;
    const angle = wd * frame;
    const pos = Math.exp(-decay * frame) * (phaseCoeff * Math.sin(angle) - Math.cos(angle)) + 1;
    this.cache.set(frame, pos);
    return pos;
  }
}

export const defaultSpring = new DampedSpring(60, 0.63);

function cubicBezier(u: number, p0: number, p1: number, p2: number, p3: number): number {
  const inv = 1 - u;
  return inv * inv * inv * p0 + 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u * p3;
}

function solveSegmentY(
  xTarget: number,
  x0: number,
  x1: number,
  x2: number,
  x3: number,
  y0: number,
  y1: number,
  y2: number,
  y3: number,
): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) * 0.5;
    const x = cubicBezier(mid, x0, x1, x2, x3);
    if (x < xTarget) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const u = (lo + hi) * 0.5;
  return cubicBezier(u, y0, y1, y2, y3);
}

export function emphasizedInterpolate(fraction: number): number {
  if (fraction <= 0) return 0;
  if (fraction >= 1) return 1;
  if (fraction <= 0.166666) {
    return solveSegmentY(fraction, 0, 0.05, 0.133333, 0.166666, 0, 0, 0.06, 0.4);
  }
  return solveSegmentY(fraction, 0.166666, 0.208333, 0.25, 1, 0.4, 0.82, 1, 1);
}

export function cosineZoomIn(fraction: number): number {
  if (fraction <= 0) return 0;
  if (fraction >= 1) return 1;
  return (Math.cos((fraction - 1) * Math.PI) + 1) * 0.5;
}

export function calculateBackgroundScale(elapsedMs: number): number {
  if (elapsedMs < 250) return 0;
  if (elapsedMs >= 1083) return 1;
  const eased = emphasizedInterpolate((elapsedMs - 250) / 833);
  return eased * 0.2 + 0.8;
}

export function calculateBackgroundAlpha(elapsedMs: number): number {
  if (elapsedMs < 250) return 0;
  if (elapsedMs < 583) return (elapsedMs - 250) / 333;
  return 1;
}
