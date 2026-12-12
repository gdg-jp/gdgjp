import QRCode, { type QRCode as EncodedQr } from "qrcode";
import type { QrColorPalette } from "./m3-theme";
import {
  calculateBackgroundAlpha,
  calculateBackgroundScale,
  cosineZoomIn,
  defaultSpring,
  emphasizedInterpolate,
} from "./motion";
import {
  COOKIE_HALF_RATIO,
  type ShapeKind,
  buildOrganicBackgroundPathD,
  buildShapePathD,
  cookieNormalizedRadius,
  getCachedBackgroundPath2D,
  getCachedPath2D,
} from "./shapes";
import type { ErrorCorrectionLevel } from "./types";

const QR_AREA_RATIO = 0.77;

export type AnimationStyle =
  | "none"
  | "zoomIn"
  | "emphasizedZoomIn"
  | "springZoomIn"
  | "rotateEmphasizedZoomIn";

export type ColorSlot =
  | "finder"
  | "fgPrimary"
  | "fgSecondary"
  | "fgAccent"
  | "bgDot1"
  | "bgDot2"
  | "bgDot3";

export interface ShapeDescriptor {
  col: number;
  row: number;
  w: number;
  h: number;
  kind: ShapeKind;
  colorSlot: ColorSlot;
  animationStyle: AnimationStyle;
  startDelay: number;
  duration: number;
  initialRotation: number;
  skipStartProgress: number;
}

export interface AmbientDot {
  nx: number;
  ny: number;
  ns: number;
  alpha: number;
  colorSlot: "bgDot1" | "bgDot2" | "bgDot3";
  phase: number;
  wiggleAmp: number;
}

export interface MaterialQrPlan {
  content: string;
  ecLevel: ErrorCorrectionLevel;
  size: number;
  matrix: boolean[][];
  finderShapes: ShapeDescriptor[];
  dataShapes: ShapeDescriptor[];
  backgroundShapes: ShapeDescriptor[];
  ambientDots: AmbientDot[];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle<T>(arr: readonly T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const S1_SHAPES: readonly ShapeKind[] = ["s1_circle", "s1_drop", "s1_square"];
const LARGE_SQUARE_SHAPES: readonly ShapeKind[] = [
  "square_circle",
  "square_circle",
  "square_circle",
  "square_wiggle_star",
  "square_hexagonal",
  "square_clover",
];
const FINDER_CENTER_SHAPES: readonly ShapeKind[] = [
  "square_wiggle_star",
  "square_hexagonal",
  "square_circle",
];
const FG_MAIN_SLOTS: readonly ColorSlot[] = ["fgPrimary", "fgSecondary"];
const BG_DOT_SLOTS: readonly ("bgDot1" | "bgDot2" | "bgDot3")[] = ["bgDot1", "bgDot2", "bgDot3"];

function generateAmbientDots(n: number, rng: () => number): AmbientDot[] {
  const dots: AmbientDot[] = [];
  const origin = (1 - QR_AREA_RATIO) * 0.5;
  const modNorm = QR_AREA_RATIO / n;
  const dotSize = modNorm * 0.8;
  const edgeMargin = modNorm * 0.7;
  const padCells = 3;

  for (let row = -padCells; row < n + padCells; row++) {
    for (let col = -padCells; col < n + padCells; col++) {
      if (row >= 0 && row < n && col >= 0 && col < n) continue;

      const distCol = col < 0 ? -col : col >= n ? col - n + 1 : 0;
      const distRow = row < 0 ? -row : row >= n ? row - n + 1 : 0;
      const ring = Math.max(distCol, distRow);
      const keepChance = ring === 1 ? 0.42 : ring === 2 ? 0.26 : 0.16;
      if (rng() > keepChance) continue;

      const jitterX = (rng() - 0.5) * 0.36;
      const jitterY = (rng() - 0.5) * 0.36;
      const nx = origin + (col + 0.5 + jitterX) * modNorm;
      const ny = origin + (row + 0.5 + jitterY) * modNorm;

      const dx = nx - 0.5;
      const dy = ny - 0.5;
      const r = Math.hypot(dx, dy);
      const maxR = COOKIE_HALF_RATIO * cookieNormalizedRadius(Math.atan2(dy, dx)) - edgeMargin;
      if (r > maxR) continue;

      const fade = Math.min(1, (maxR - r) / (modNorm * 1.8));
      dots.push({
        nx,
        ny,
        ns: dotSize,
        alpha: 0.5 + 0.5 * fade,
        colorSlot: pick(BG_DOT_SLOTS, rng),
        phase: rng() * Math.PI * 2,
        wiggleAmp: modNorm * (0.08 + rng() * 0.08),
      });
    }
  }
  return dots;
}

export type QrPlanResult =
  | { status: "empty" }
  | { status: "tooLarge"; ecLevel: ErrorCorrectionLevel }
  | { status: "ready"; plan: MaterialQrPlan };

export function buildMaterialQrPlan(
  content: string,
  ecLevel: ErrorCorrectionLevel,
  patternSeed: number,
): QrPlanResult {
  if (!content) return { status: "empty" };

  let qr: EncodedQr;
  try {
    qr = QRCode.create(content, { errorCorrectionLevel: ecLevel });
  } catch {
    return { status: "tooLarge", ecLevel };
  }
  return { status: "ready", plan: planMaterialShapes(content, ecLevel, patternSeed, qr) };
}

function planMaterialShapes(
  content: string,
  ecLevel: ErrorCorrectionLevel,
  patternSeed: number,
  qr: EncodedQr,
): MaterialQrPlan {
  const n = qr.modules.size;
  const matrix: boolean[][] = Array.from({ length: n }, (_, row) =>
    Array.from({ length: n }, (_, col) => Boolean(qr.modules.get(row, col))),
  );
  const created: boolean[][] = Array.from({ length: n }, () => Array(n).fill(false));
  const rng = mulberry32(patternSeed);

  const finderShapes: ShapeDescriptor[] = [];
  const dataShapes: ShapeDescriptor[] = [];
  const backgroundShapes: ShapeDescriptor[] = [];

  const isForeground = (col: number, row: number) => matrix[row][col];

  const markCreated = (col: number, row: number, w: number, h: number) => {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        created[row + dy][col + dx] = true;
      }
    }
  };

  const blockIsFreeAndForeground = (col: number, row: number, w: number, h: number) => {
    if (col + w > n || row + h > n) return false;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (created[row + dy][col + dx] || !isForeground(col + dx, row + dy)) {
          return false;
        }
      }
    }
    return true;
  };

  const ratioToCenter = (col: number, row: number, w: number, h: number) => {
    const half = n * 0.5;
    const maxDist = Math.SQRT2 * half;
    const dx = col + w * 0.5 - half;
    const dy = row + h * 0.5 - half;
    return Math.hypot(dx, dy) / maxDist;
  };

  const calcStartDelay = (col: number, row: number, w: number, h: number) => {
    const base = Math.floor(ratioToCenter(col, row, w, h) * 1000);
    const jitter = w === 1 && h === 1 ? 0 : Math.floor(rng() * 400);
    return base + jitter;
  };

  const pickFgColorSlot = (w: number, h: number): ColorSlot => {
    if (w === 1 && h === 1 && rng() <= 0.16) {
      return "fgAccent";
    }
    return pick(FG_MAIN_SLOTS, rng);
  };

  const addShape = (
    list: ShapeDescriptor[],
    col: number,
    row: number,
    w: number,
    h: number,
    kind: ShapeKind,
    colorSlot: ColorSlot,
    opts: Partial<
      Pick<
        ShapeDescriptor,
        "animationStyle" | "startDelay" | "duration" | "initialRotation" | "skipStartProgress"
      >
    > = {},
  ) => {
    list.push({
      col,
      row,
      w,
      h,
      kind,
      colorSlot,
      animationStyle: opts.animationStyle ?? "springZoomIn",
      startDelay: opts.startDelay ?? calcStartDelay(col, row, w, h),
      duration: opts.duration ?? 1000,
      initialRotation: opts.initialRotation ?? 0,
      skipStartProgress: opts.skipStartProgress ?? 0,
    });
    markCreated(col, row, w, h);
  };

  const finderCorners: Array<[number, number]> = [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ];
  for (const [cx, cy] of finderCorners) {
    addShape(finderShapes, cx, cy, 7, 7, "finder_ring", "finder", {
      animationStyle: "emphasizedZoomIn",
      startDelay: 833,
      duration: 834,
    });
  }

  const centerKinds = shuffle(FINDER_CENTER_SHAPES, rng);
  const finderCenters: Array<[number, number]> = [
    [2, 2],
    [n - 5, 2],
    [2, n - 5],
  ];
  finderCenters.forEach(([cx, cy], idx) => {
    addShape(finderShapes, cx, cy, 3, 3, centerKinds[idx % centerKinds.length], "finder", {
      animationStyle: "rotateEmphasizedZoomIn",
      startDelay: 1167,
      duration: 1667,
    });
  });

  for (const sqSize of [3, 2]) {
    for (let row = 0; row <= n - sqSize; row++) {
      for (let col = 0; col <= n - sqSize; col++) {
        if (blockIsFreeAndForeground(col, row, sqSize, sqSize)) {
          addShape(
            dataShapes,
            col,
            row,
            sqSize,
            sqSize,
            pick(LARGE_SQUARE_SHAPES, rng),
            pickFgColorSlot(sqSize, sqSize),
            {
              animationStyle: "springZoomIn",
              initialRotation: Math.floor(rng() * 4),
            },
          );
        }
      }
    }
  }

  const createHorizontalBar = (col: number, row: number, barLen: number) => {
    if (barLen <= 2 || (barLen === 3 && rng() < 0.5)) {
      addShape(dataShapes, col, row, barLen, 1, "bar_capsule", pickFgColorSlot(barLen, 1), {
        animationStyle: "springZoomIn",
      });
      return;
    }

    if (rng() > 0.5) {
      addShape(dataShapes, col, row, 1, 1, "s1_semi_circle", pickFgColorSlot(1, 1), {
        animationStyle: "zoomIn",
        skipStartProgress: 0.3,
      });
      addShape(
        dataShapes,
        col + 1,
        row,
        barLen - 1,
        1,
        "bar_half_capsule",
        pickFgColorSlot(barLen - 1, 1),
        {
          animationStyle: "springZoomIn",
        },
      );
    } else {
      addShape(
        dataShapes,
        col,
        row,
        barLen - 1,
        1,
        "bar_half_capsule",
        pickFgColorSlot(barLen - 1, 1),
        {
          animationStyle: "springZoomIn",
          initialRotation: 2,
        },
      );
      addShape(dataShapes, col + barLen - 1, row, 1, 1, "s1_semi_circle", pickFgColorSlot(1, 1), {
        animationStyle: "zoomIn",
        initialRotation: 2,
        skipStartProgress: 0.3,
      });
    }
  };

  const createVerticalBar = (col: number, row: number, barLen: number) => {
    if (barLen <= 2 || (barLen === 3 && rng() < 0.5)) {
      addShape(dataShapes, col, row, 1, barLen, "bar_capsule", pickFgColorSlot(1, barLen), {
        animationStyle: "springZoomIn",
      });
      return;
    }

    if (rng() > 0.5) {
      addShape(dataShapes, col, row, 1, 1, "s1_semi_circle", pickFgColorSlot(1, 1), {
        animationStyle: "zoomIn",
        initialRotation: 1,
        skipStartProgress: 0.3,
      });
      addShape(
        dataShapes,
        col,
        row + 1,
        1,
        barLen - 1,
        "bar_half_capsule",
        pickFgColorSlot(1, barLen - 1),
        {
          animationStyle: "springZoomIn",
        },
      );
    } else {
      addShape(
        dataShapes,
        col,
        row,
        1,
        barLen - 1,
        "bar_half_capsule",
        pickFgColorSlot(1, barLen - 1),
        {
          animationStyle: "springZoomIn",
          initialRotation: 2,
        },
      );
      addShape(dataShapes, col, row + barLen - 1, 1, 1, "s1_semi_circle", pickFgColorSlot(1, 1), {
        animationStyle: "zoomIn",
        initialRotation: 3,
        skipStartProgress: 0.3,
      });
    }
  };

  for (const barLen of [4, 3, 2]) {
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        if (created[row][col] || !isForeground(col, row)) continue;
        const tryH = () => {
          if (blockIsFreeAndForeground(col, row, barLen, 1)) {
            createHorizontalBar(col, row, barLen);
          }
        };
        const tryV = () => {
          if (blockIsFreeAndForeground(col, row, 1, barLen)) {
            createVerticalBar(col, row, barLen);
          }
        };
        if (rng() < 0.5) {
          tryH();
          tryV();
        } else {
          tryV();
          tryH();
        }
      }
    }
  }

  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (!created[row][col] && isForeground(col, row)) {
        addShape(dataShapes, col, row, 1, 1, pick(S1_SHAPES, rng), pickFgColorSlot(1, 1), {
          animationStyle: "zoomIn",
          skipStartProgress: 0.3,
          initialRotation: Math.floor(rng() * 4),
        });
      }
    }
  }

  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (!created[row][col] && !isForeground(col, row)) {
        const delay = 83 + Math.floor(1250 * ratioToCenter(col, row, 1, 1));
        addShape(backgroundShapes, col, row, 1, 1, pick(S1_SHAPES, rng), pick(BG_DOT_SLOTS, rng), {
          animationStyle: "emphasizedZoomIn",
          startDelay: delay,
          skipStartProgress: 0.3,
        });
      }
    }
  }

  return {
    content,
    ecLevel,
    size: n,
    matrix,
    finderShapes,
    dataShapes,
    backgroundShapes,
    ambientDots: generateAmbientDots(n, rng),
  };
}

function resolveColor(slot: ColorSlot, palette: QrColorPalette): string {
  switch (slot) {
    case "finder":
    case "fgPrimary":
      return palette.primaryForeground;
    case "fgSecondary":
      return palette.secondaryForeground;
    case "fgAccent":
      return palette.accentForeground;
    case "bgDot1":
      return palette.backgroundDot1;
    case "bgDot2":
      return palette.backgroundDot2;
    case "bgDot3":
      return palette.backgroundDot3;
  }
}

interface DrawTransform {
  visible: boolean;
  scale: number;
  extraRotationDeg: number;
}

function computeShapeTransform(
  shape: ShapeDescriptor,
  elapsedMs: number,
  animate: boolean,
): DrawTransform {
  if (!animate) {
    return { visible: true, scale: 1, extraRotationDeg: 0 };
  }
  if (elapsedMs < shape.startDelay) {
    return { visible: false, scale: 0, extraRotationDeg: 0 };
  }
  const local = elapsedMs - shape.startDelay;
  const dur = shape.duration > 0 ? shape.duration : 1000;

  switch (shape.animationStyle) {
    case "none":
      return { visible: true, scale: 1, extraRotationDeg: 0 };
    case "zoomIn": {
      if (local / dur < shape.skipStartProgress) {
        return { visible: false, scale: 0, extraRotationDeg: 0 };
      }
      if (local <= dur) {
        return { visible: true, scale: cosineZoomIn(local / dur), extraRotationDeg: 0 };
      }
      return { visible: true, scale: 1, extraRotationDeg: 0 };
    }
    case "emphasizedZoomIn": {
      if (local / dur < shape.skipStartProgress) {
        return { visible: false, scale: 0, extraRotationDeg: 0 };
      }
      if (local <= dur) {
        return {
          visible: true,
          scale: emphasizedInterpolate(local / dur),
          extraRotationDeg: 0,
        };
      }
      return { visible: true, scale: 1, extraRotationDeg: 0 };
    }
    case "springZoomIn": {
      if (local > 1500) {
        return { visible: true, scale: 1, extraRotationDeg: 0 };
      }
      return {
        visible: true,
        scale: Math.max(0, defaultSpring.positionAtMs(local)),
        extraRotationDeg: 0,
      };
    }
    case "rotateEmphasizedZoomIn": {
      const continuousSpin = ((local - dur) * 360) / 4410;
      if (local <= dur) {
        const progress = emphasizedInterpolate(local / dur);
        return {
          visible: true,
          scale: progress,
          extraRotationDeg: progress * 180 + continuousSpin,
        };
      }
      return {
        visible: true,
        scale: 1,
        extraRotationDeg: continuousSpin,
      };
    }
  }
}

function drawShapeDescriptor(
  ctx: CanvasRenderingContext2D,
  shape: ShapeDescriptor,
  originX: number,
  originY: number,
  moduleSize: number,
  elapsedMs: number,
  animate: boolean,
  palette: QrColorPalette,
): void {
  const tr = computeShapeTransform(shape, elapsedMs, animate);
  if (!tr.visible || tr.scale <= 0.001) return;

  const w = shape.w * moduleSize;
  const h = shape.h * moduleSize;
  const cx = originX + (shape.col + shape.w * 0.5) * moduleSize;
  const cy = originY + (shape.row + shape.h * 0.5) * moduleSize;

  ctx.save();
  ctx.translate(cx, cy);

  const totalAngleRad = ((shape.initialRotation * 90 + tr.extraRotationDeg) * Math.PI) / 180;
  if (totalAngleRad !== 0) {
    ctx.rotate(totalAngleRad);
  }
  if (tr.scale !== 1) {
    ctx.scale(tr.scale, tr.scale);
  }
  ctx.translate(-w * 0.5, -h * 0.5);

  ctx.fillStyle = resolveColor(shape.colorSlot, palette);
  const path = getCachedPath2D(shape.kind, w, h);
  if (shape.kind === "finder_ring") {
    ctx.fill(path, "evenodd");
  } else {
    ctx.fill(path);
  }
  ctx.restore();
}

export interface RenderOptions {
  animate: boolean;
  standardMode: boolean;
}

export function renderMaterialQrFrame(
  ctx: CanvasRenderingContext2D,
  plan: MaterialQrPlan,
  canvasSize: number,
  elapsedMs: number,
  palette: QrColorPalette,
  options: RenderOptions,
): void {
  ctx.clearRect(0, 0, canvasSize, canvasSize);

  if (options.standardMode) {
    renderStandardQrOnCanvas(ctx, plan.matrix, canvasSize);
    return;
  }

  const bgScale = options.animate ? calculateBackgroundScale(elapsedMs) : 1;
  const bgAlpha = options.animate ? calculateBackgroundAlpha(elapsedMs) : 1;

  if (bgScale > 0.001 && bgAlpha > 0.001) {
    ctx.save();
    ctx.globalAlpha = bgAlpha;
    ctx.translate(canvasSize * 0.5, canvasSize * 0.5);
    ctx.scale(bgScale, bgScale);
    ctx.translate(-canvasSize * 0.5, -canvasSize * 0.5);

    ctx.fillStyle = palette.backgroundSurface;
    ctx.fill(getCachedBackgroundPath2D(canvasSize));

    const tSec = options.animate ? elapsedMs / 1000 : 0;
    for (const dot of plan.ambientDots) {
      const dx = Math.sin(tSec * 1.4 + dot.phase) * dot.wiggleAmp * canvasSize;
      const dy = Math.cos(tSec * 1.1 + dot.phase * 1.3) * dot.wiggleAmp * canvasSize;
      const s = dot.ns * canvasSize * (1 + 0.05 * Math.sin(tSec * 1.6 + dot.phase));
      const x = dot.nx * canvasSize + dx - s * 0.5;
      const y = dot.ny * canvasSize + dy - s * 0.5;
      ctx.globalAlpha = bgAlpha * dot.alpha;
      ctx.fillStyle = resolveColor(dot.colorSlot, palette);
      ctx.beginPath();
      ctx.roundRect(x, y, s, s, s * 0.28);
      ctx.fill();
    }
    ctx.restore();
  }

  const qrArea = canvasSize * QR_AREA_RATIO;
  const moduleSize = qrArea / plan.size;
  const originX = (canvasSize - qrArea) * 0.5;
  const originY = (canvasSize - qrArea) * 0.5;

  for (const shape of plan.backgroundShapes) {
    drawShapeDescriptor(
      ctx,
      shape,
      originX,
      originY,
      moduleSize,
      elapsedMs,
      options.animate,
      palette,
    );
  }

  for (const shape of plan.dataShapes) {
    drawShapeDescriptor(
      ctx,
      shape,
      originX,
      originY,
      moduleSize,
      elapsedMs,
      options.animate,
      palette,
    );
  }

  for (const shape of plan.finderShapes) {
    drawShapeDescriptor(
      ctx,
      shape,
      originX,
      originY,
      moduleSize,
      elapsedMs,
      options.animate,
      palette,
    );
  }
}

export function renderStandardQrOnCanvas(
  ctx: CanvasRenderingContext2D,
  matrix: boolean[][],
  canvasSize: number,
): void {
  const n = matrix.length;
  const quietZone = 4;
  const total = n + quietZone * 2;
  const mod = canvasSize / total;

  const r = canvasSize * 0.08;
  ctx.save();
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(0, 0, canvasSize, canvasSize, r);
  ctx.fill();

  ctx.fillStyle = "#000000";
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (matrix[row][col]) {
        const x = Math.floor((col + quietZone) * mod);
        const y = Math.floor((row + quietZone) * mod);
        const w = Math.ceil((col + quietZone + 1) * mod) - x;
        const h = Math.ceil((row + quietZone + 1) * mod) - y;
        ctx.fillRect(x, y, w, h);
      }
    }
  }
  ctx.restore();
}

export function exportQrToSvg(
  plan: MaterialQrPlan,
  palette: QrColorPalette,
  standardMode: boolean,
  exportSize = 1000,
): string {
  if (standardMode) {
    const n = plan.size;
    const quietZone = 4;
    const total = n + quietZone * 2;
    const runs: string[] = [];
    for (let row = 0; row < n; row++) {
      let col = 0;
      while (col < n) {
        if (!plan.matrix[row][col]) {
          col++;
          continue;
        }
        const start = col;
        while (col < n && plan.matrix[row][col]) col++;
        runs.push(`M${start + quietZone} ${row + quietZone}h${col - start}v1h-${col - start}z`);
      }
    }
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${exportSize}" height="${exportSize}" shape-rendering="crispEdges">`,
      `  <rect width="${total}" height="${total}" rx="${(total * 0.08).toFixed(2)}" fill="#FFFFFF"/>`,
      `  <path fill="#000000" d="${runs.join("")}"/>`,
      "</svg>",
    ].join("\n");
  }

  const qrArea = exportSize * QR_AREA_RATIO;
  const moduleSize = qrArea / plan.size;
  const originX = (exportSize - qrArea) * 0.5;
  const originY = (exportSize - qrArea) * 0.5;

  const bgPath = buildOrganicBackgroundPathD(exportSize);
  const ambientMarkup = plan.ambientDots
    .map((dot) => {
      const s = dot.ns * exportSize;
      const x = (dot.nx * exportSize - s * 0.5).toFixed(2);
      const y = (dot.ny * exportSize - s * 0.5).toFixed(2);
      const r = (s * 0.28).toFixed(2);
      return `<rect x="${x}" y="${y}" width="${s.toFixed(2)}" height="${s.toFixed(2)}" rx="${r}" fill="${resolveColor(dot.colorSlot, palette)}" opacity="${dot.alpha.toFixed(2)}"/>`;
    })
    .join("\n    ");

  const shapeToSvg = (shape: ShapeDescriptor) => {
    const w = shape.w * moduleSize;
    const h = shape.h * moduleSize;
    const cx = originX + (shape.col + shape.w * 0.5) * moduleSize;
    const cy = originY + (shape.row + shape.h * 0.5) * moduleSize;
    const rot = shape.initialRotation * 90;
    const transform =
      rot !== 0
        ? `translate(${cx.toFixed(2)} ${cy.toFixed(2)}) rotate(${rot}) translate(${(-w * 0.5).toFixed(2)} ${(-h * 0.5).toFixed(2)})`
        : `translate(${(cx - w * 0.5).toFixed(2)} ${(cy - h * 0.5).toFixed(2)})`;
    const d = buildShapePathD(shape.kind, w, h);
    const fillRule = shape.kind === "finder_ring" ? ' fill-rule="evenodd"' : "";
    return `<path d="${d}" fill="${resolveColor(shape.colorSlot, palette)}"${fillRule} transform="${transform}"/>`;
  };

  const allShapes = [...plan.backgroundShapes, ...plan.dataShapes, ...plan.finderShapes]
    .map(shapeToSvg)
    .join("\n    ");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${exportSize} ${exportSize}" width="${exportSize}" height="${exportSize}">`,
    `  <path d="${bgPath}" fill="${palette.backgroundSurface}"/>`,
    `  <g id="ambient-dots">\n    ${ambientMarkup}\n  </g>`,
    `  <g id="qr-modules">\n    ${allShapes}\n  </g>`,
    "</svg>",
  ].join("\n");
}

export function exportQrToPngDataUrl(
  plan: MaterialQrPlan,
  palette: QrColorPalette,
  standardMode: boolean,
  exportSize = 1200,
): string {
  const canvas = document.createElement("canvas");
  canvas.width = exportSize;
  canvas.height = exportSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  renderMaterialQrFrame(ctx, plan, exportSize, 4000, palette, {
    animate: false,
    standardMode,
  });
  return canvas.toDataURL("image/png");
}
