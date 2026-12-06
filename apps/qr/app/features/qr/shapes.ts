export type ShapeKind =
  | "s1_circle"
  | "s1_drop"
  | "s1_square"
  | "s1_semi_circle"
  | "square_circle"
  | "square_clover"
  | "square_hexagonal"
  | "square_meteoroid"
  | "square_wiggle_star"
  | "finder_ring"
  | "bar_capsule"
  | "bar_half_capsule";

const TAU = Math.PI * 2;

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString();
}

function roundedPolygonPath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sides: number,
  cornerFactor: number,
  startAngle = -Math.PI / 2,
): string {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < sides; i++) {
    const a = startAngle + (i / sides) * TAU;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  const cmds: string[] = [];
  for (let i = 0; i < sides; i++) {
    const prev = pts[(i - 1 + sides) % sides];
    const curr = pts[i];
    const next = pts[(i + 1) % sides];

    const sx = curr[0] + (prev[0] - curr[0]) * cornerFactor;
    const sy = curr[1] + (prev[1] - curr[1]) * cornerFactor;
    const ex = curr[0] + (next[0] - curr[0]) * cornerFactor;
    const ey = curr[1] + (next[1] - curr[1]) * cornerFactor;

    if (i === 0) {
      cmds.push(`M ${fmt(sx)} ${fmt(sy)}`);
    } else {
      cmds.push(`L ${fmt(sx)} ${fmt(sy)}`);
    }
    cmds.push(`Q ${fmt(curr[0])} ${fmt(curr[1])} ${fmt(ex)} ${fmt(ey)}`);
  }
  cmds.push("Z");
  return cmds.join(" ");
}

function polarWavePath(
  cx: number,
  cy: number,
  baseRadius: number,
  amplitude: number,
  lobes: number,
  phase = 0,
  samples = 72,
): string {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < samples; i++) {
    const theta = (i / samples) * TAU;
    const r = baseRadius + amplitude * Math.cos(lobes * theta + phase);
    pts.push([cx + Math.cos(theta) * r, cy + Math.sin(theta) * r]);
  }
  const cmds: string[] = [];
  for (let i = 0; i < samples; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % samples];
    const mx = (p0[0] + p1[0]) * 0.5;
    const my = (p0[1] + p1[1]) * 0.5;
    if (i === 0) {
      const prev = pts[samples - 1];
      cmds.push(`M ${fmt((prev[0] + p0[0]) * 0.5)} ${fmt((prev[1] + p0[1]) * 0.5)}`);
    }
    cmds.push(`Q ${fmt(p0[0])} ${fmt(p0[1])} ${fmt(mx)} ${fmt(my)}`);
  }
  cmds.push("Z");
  return cmds.join(" ");
}

function roundedRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  rTL: number,
  rTR: number,
  rBR: number,
  rBL: number,
): string {
  const maxR = Math.min(w, h) * 0.5;
  const tl = Math.min(rTL, maxR);
  const tr = Math.min(rTR, maxR);
  const br = Math.min(rBR, maxR);
  const bl = Math.min(rBL, maxR);
  return [
    `M ${fmt(x + tl)} ${fmt(y)}`,
    `L ${fmt(x + w - tr)} ${fmt(y)}`,
    tr > 0 ? `Q ${fmt(x + w)} ${fmt(y)} ${fmt(x + w)} ${fmt(y + tr)}` : "",
    `L ${fmt(x + w)} ${fmt(y + h - br)}`,
    br > 0 ? `Q ${fmt(x + w)} ${fmt(y + h)} ${fmt(x + w - br)} ${fmt(y + h)}` : "",
    `L ${fmt(x + bl)} ${fmt(y + h)}`,
    bl > 0 ? `Q ${fmt(x)} ${fmt(y + h)} ${fmt(x)} ${fmt(y + h - bl)}` : "",
    `L ${fmt(x)} ${fmt(y + tl)}`,
    tl > 0 ? `Q ${fmt(x)} ${fmt(y)} ${fmt(x + tl)} ${fmt(y)}` : "",
    "Z",
  ]
    .filter(Boolean)
    .join(" ");
}

export function buildShapePathD(kind: ShapeKind, w: number, h: number): string {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const minSide = Math.min(w, h);

  switch (kind) {
    case "s1_circle": {
      const r = minSide * 0.455;
      return `M ${fmt(cx - r)} ${fmt(cy)} A ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(cx + r)} ${fmt(cy)} A ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(cx - r)} ${fmt(cy)} Z`;
    }
    case "s1_drop": {
      const pad = minSide * 0.05;
      const s = minSide - pad * 2;
      return roundedRectPath(pad, pad, s, s, s * 0.48, s * 0.48, s * 0.48, s * 0.12);
    }
    case "s1_square": {
      const pad = minSide * 0.06;
      const s = minSide - pad * 2;
      const r = s * 0.28;
      return roundedRectPath(pad, pad, s, s, r, r, r, r);
    }
    case "s1_semi_circle": {
      const pad = minSide * 0.04;
      const s = minSide - pad * 2;
      return roundedRectPath(pad, pad, w - pad, s, s * 0.5, 0, 0, s * 0.5);
    }
    case "square_circle": {
      const r = minSide * 0.475;
      return `M ${fmt(cx - r)} ${fmt(cy)} A ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(cx + r)} ${fmt(cy)} A ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(cx - r)} ${fmt(cy)} Z`;
    }
    case "square_clover":
      return polarWavePath(cx, cy, minSide * 0.415, minSide * 0.085, 4, Math.PI / 4, 64);
    case "square_hexagonal":
      return roundedPolygonPath(cx, cy, minSide * 0.495, minSide * 0.495, 6, 0.28, -Math.PI / 2);
    case "square_meteoroid":
      return polarWavePath(cx, cy, minSide * 0.415, minSide * 0.095, 4, 0, 64);
    case "square_wiggle_star":
      return polarWavePath(cx, cy, minSide * 0.43, minSide * 0.068, 8, 0, 96);
    case "finder_ring": {
      const mod = minSide / 7;
      const outerPad = mod * 0.05;
      const outerS = minSide - outerPad * 2;
      const outerR = mod * 1.95;
      const innerOffset = mod * 1.04;
      const innerS = minSide - innerOffset * 2;
      const innerR = mod * 1.12;
      const outer = roundedRectPath(
        outerPad,
        outerPad,
        outerS,
        outerS,
        outerR,
        outerR,
        outerR,
        outerR,
      );
      const inner = roundedRectPath(
        innerOffset,
        innerOffset,
        innerS,
        innerS,
        innerR,
        innerR,
        innerR,
        innerR,
      );
      return `${outer} ${inner}`;
    }
    case "bar_capsule": {
      const pad = minSide * 0.045;
      const bw = w - pad * 2;
      const bh = h - pad * 2;
      const r = Math.min(bw, bh) * 0.5;
      return roundedRectPath(pad, pad, bw, bh, r, r, r, r);
    }
    case "bar_half_capsule": {
      const pad = minSide * 0.04;
      const bh = h - pad * 2;
      const r = bh * 0.5;
      return roundedRectPath(0, pad, w - pad, bh, 0, r, r, 0);
    }
  }
}

export function buildOrganicBackgroundPathD(size: number): string {
  const c = size * 0.5;
  return polarWavePath(c, c, size * 0.468, size * 0.022, 12, Math.PI / 12, 120);
}

const path2DCache = new Map<string, Path2D>();

export function getCachedPath2D(kind: ShapeKind, w: number, h: number): Path2D {
  const key = `${kind}:${w.toFixed(1)}:${h.toFixed(1)}`;
  const hit = path2DCache.get(key);
  if (hit) return hit;
  const p = new Path2D(buildShapePathD(kind, w, h));
  if (path2DCache.size > 400) {
    path2DCache.clear();
  }
  path2DCache.set(key, p);
  return p;
}

const bgPathCache = new Map<string, Path2D>();

export function getCachedBackgroundPath2D(size: number): Path2D {
  const key = size.toFixed(1);
  const hit = bgPathCache.get(key);
  if (hit) return hit;
  const p = new Path2D(buildOrganicBackgroundPathD(size));
  if (bgPathCache.size > 20) bgPathCache.clear();
  bgPathCache.set(key, p);
  return p;
}
