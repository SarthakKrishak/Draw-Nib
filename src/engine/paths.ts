// Outlines and SVG paths.
import { getStroke } from "perfect-freehand";
import type { ArrowShape, Dash, Geo, InkPoint, Vec } from "./types";
import { add, dist, lerp, mul, random, rotate, sub } from "./vec";

/** ".01" to ".99", with nothing for zero. */
const HUNDREDTHS = Array.from({ length: 100 }, (_, i) => (i ? String(i / 100).slice(1) : ""));

/**
 * A number with at most two decimals, as text. Writing out decimals is by far
 * the slowest part of drawing a stroke, and whole numbers are much quicker.
 */
export function f(n: number): string {
  const h = Math.round(n * 100);
  if (!(h > -1e9 && h < 1e9)) return String(h / 100);
  const a = h < 0 ? -h : h;
  const whole = (a / 100) | 0;
  return `${h < 0 ? "-" : ""}${whole}${HUNDREDTHS[a - whole * 100]}`;
}

// ── Geo outlines ─────────────────────────────────────────────────────────────

export interface Outline {
  points: Vec[];
  /** A curve sampled into many points, rather than a polygon with corners. */
  smooth: boolean;
  /** Extra strokes inside the outline (the tick in a check box). */
  inner: Vec[][];
}

const unit = (pts: [number, number][], w: number, h: number): Vec[] => pts.map(([x, y]) => ({ x: x * w, y: y * h }));

function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number): Vec[] {
  const n = Math.max(6, Math.ceil((Math.abs(to - from) * Math.max(rx, ry)) / 5));
  return Array.from({ length: n }, (_, i) => {
    const t = from + ((to - from) * i) / n;
    return { x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry };
  });
}

function bezier(a: Vec, b: Vec, c: Vec, d: Vec, n = 16): Vec[] {
  return Array.from({ length: n }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return {
      x: a.x * k[0] + b.x * k[1] + c.x * k[2] + d.x * k[3],
      y: a.y * k[0] + b.y * k[1] + c.y * k[2] + d.y * k[3],
    };
  });
}

function blockArrow(w: number, h: number, dir: "left" | "right" | "up" | "down"): Vec[] {
  const across = dir === "up" || dir === "down";
  const [len, wide] = across ? [h, w] : [w, h];
  const head = Math.min(len * 0.5, wide * 0.6);
  // Pointing right, then turned.
  const pts: [number, number][] = [
    [0, wide * 0.25], [len - head, wide * 0.25], [len - head, 0], [len, wide / 2],
    [len - head, wide], [len - head, wide * 0.75], [0, wide * 0.75],
  ];
  return pts.map(([a, b]) => {
    if (dir === "right") return { x: a, y: b };
    if (dir === "left") return { x: w - a, y: b };
    if (dir === "down") return { x: b, y: a };
    return { x: b, y: h - a };
  });
}

function cloud(w: number, h: number): Vec[] {
  // Bumps placed around an inner ellipse; each arc runs between neighbours.
  const n = Math.max(6, Math.min(14, Math.round((w + h) / 60) + 5));
  const inset = Math.min(w, h) * 0.14;
  const at = (i: number): Vec => {
    const t = (i / n) * Math.PI * 2 - Math.PI / 2;
    return { x: w / 2 + Math.cos(t) * (w / 2 - inset), y: h / 2 + Math.sin(t) * (h / 2 - inset) };
  };
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const a = at(i);
    const b = at(i + 1);
    const mid = lerp(a, b, 0.5);
    const r = dist(a, b) / 2;
    const start = Math.atan2(a.y - mid.y, a.x - mid.x);
    const bulge = Math.min(1, inset / r);
    for (let k = 0; k < 10; k++) {
      const p = rotate({ x: Math.cos((k / 10) * Math.PI) * r, y: Math.sin((k / 10) * Math.PI) * r * bulge }, start);
      out.push(add(mid, p));
    }
  }
  return out;
}

export function geoOutline(geo: Geo, w: number, h: number): Outline {
  const poly = (points: Vec[], inner: Vec[][] = []): Outline => ({ points, smooth: false, inner });
  const curve = (points: Vec[]): Outline => ({ points, smooth: true, inner: [] });
  switch (geo) {
    case "rectangle":
      return poly(unit([[0, 0], [1, 0], [1, 1], [0, 1]], w, h));
    case "ellipse":
      return curve(arc(w / 2, h / 2, w / 2, h / 2, -Math.PI / 2, Math.PI * 1.5));
    case "triangle":
      return poly(unit([[0.5, 0], [1, 1], [0, 1]], w, h));
    case "diamond":
      return poly(unit([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], w, h));
    case "hexagon":
      return poly(unit([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]], w, h));
    case "rhombus": {
      const d = Math.min(w * 0.35, h * 0.4);
      return poly([{ x: d, y: 0 }, { x: w, y: 0 }, { x: w - d, y: h }, { x: 0, y: h }]);
    }
    case "pill": {
      const r = Math.min(w, h) / 2;
      return curve(
        w > h
          ? [...arc(w - r, r, r, r, -Math.PI / 2, Math.PI / 2), { x: w - r, y: h }, ...arc(r, r, r, r, Math.PI / 2, Math.PI * 1.5), { x: r, y: 0 }]
          : [...arc(r, r, r, r, -Math.PI, 0), { x: w, y: r }, ...arc(r, h - r, r, r, 0, Math.PI), { x: 0, y: h - r }],
      );
    }
    case "star": {
      const pts = Array.from({ length: 10 }, (_, i) => {
        const t = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 0.45 : 1;
        return { x: Math.cos(t) * r, y: Math.sin(t) * r };
      });
      // Stretch the star so that it fills its box exactly.
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      return poly(pts.map((p) => ({ x: ((p.x - x0) / (x1 - x0)) * w, y: ((p.y - y0) / (y1 - y0)) * h })));
    }
    case "cloud":
      return curve(cloud(w, h));
    case "heart": {
      const p = (x: number, y: number) => ({ x: x * w, y: y * h });
      return curve([
        ...bezier(p(0.5, 0.25), p(0.6, -0.08), p(1, -0.08), p(1, 0.32)),
        ...bezier(p(1, 0.32), p(1, 0.62), p(0.7, 0.8), p(0.5, 1)),
        ...bezier(p(0.5, 1), p(0.3, 0.8), p(0, 0.62), p(0, 0.32)),
        ...bezier(p(0, 0.32), p(0, -0.08), p(0.4, -0.08), p(0.5, 0.25)),
      ]);
    }
    case "x-box":
      return poly(unit([[0, 0], [1, 0], [1, 1], [0, 1]], w, h), [
        unit([[0, 0], [1, 1]], w, h),
        unit([[1, 0], [0, 1]], w, h),
      ]);
    case "check-box": {
      const s = Math.min(w, h) * 0.6;
      const o = { x: (w - s) / 2, y: (h - s) / 2 };
      return poly(unit([[0, 0], [1, 0], [1, 1], [0, 1]], w, h), [
        [{ x: 0.08, y: 0.52 }, { x: 0.38, y: 0.84 }, { x: 0.92, y: 0.16 }].map((p) => add(o, mul(p, s))),
      ]);
    }
    default:
      return poly(blockArrow(w, h, geo.slice(6) as "left"));
  }
}

// ── Paths ────────────────────────────────────────────────────────────────────

export function polyPath(points: Vec[], closed: boolean): string {
  if (!points.length) return "";
  return `M${points.map((p) => `${f(p.x)},${f(p.y)}`).join("L")}${closed ? "Z" : ""}`;
}

/** A smooth curve through the midpoints of the given points. */
export function smoothPath(points: Vec[], closed: boolean): string {
  const n = points.length;
  if (n < 3) return polyPath(points, closed);
  // Runs for every frame of every stroke, so it makes no objects along the way.
  let p = points[0];
  let next = points[1];
  if (!closed) {
    let d = `M${f(p.x)},${f(p.y)}`;
    for (let i = 1; i < n - 1; i++) {
      p = next;
      next = points[i + 1];
      const end = i === n - 2 ? 1 : 0.5;
      d += `Q${f(p.x)},${f(p.y)} ${f(p.x + (next.x - p.x) * end)},${f(p.y + (next.y - p.y) * end)}`;
    }
    return d;
  }
  const z = points[n - 1];
  let d = `M${f(z.x + (p.x - z.x) * 0.5)},${f(z.y + (p.y - z.y) * 0.5)}`;
  for (let i = 0; i < n; i++) {
    p = points[i];
    next = points[i + 1 < n ? i + 1 : 0];
    d += `Q${f(p.x)},${f(p.y)} ${f(p.x + (next.x - p.x) * 0.5)},${f(p.y + (next.y - p.y) * 0.5)}`;
  }
  return `${d}Z`;
}

/** A polygon whose corners are rounded off by up to `radius`. */
function roundedPath(points: Vec[], radius: number, closed: boolean): string {
  const n = points.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const isEnd = !closed && (i === 0 || i === n - 1);
    if (isEnd) {
      d += `${d ? "L" : "M"}${f(p.x)},${f(p.y)}`;
      continue;
    }
    const before = points[(i - 1 + n) % n];
    const after = points[(i + 1) % n];
    const a = lerp(p, before, Math.min(0.5, radius / (dist(p, before) || 1)));
    const b = lerp(p, after, Math.min(0.5, radius / (dist(p, after) || 1)));
    d += `${d ? "L" : "M"}${f(a.x)},${f(a.y)}Q${f(p.x)},${f(p.y)} ${f(b.x)},${f(b.y)}`;
  }
  return closed ? `${d}Z` : d;
}

/**
 * The hand-drawn look: the outline is traced twice, and each pass misses the
 * corners by a slightly different amount, the way a marker does.
 */
export function sketchPath(outline: Outline, stroke: number, seed: number): string {
  const box = Math.min(...[0, 1].map((k) => spread(outline.points, k)));
  const wobble = Math.min(stroke * 0.42, box * 0.05);
  const passes: string[] = [];
  for (let pass = 0; pass < 2; pass++) {
    const rand = random(seed + pass * 7919);
    const jitter = (p: Vec): Vec => ({ x: p.x + (rand() - 0.5) * 2 * wobble, y: p.y + (rand() - 0.5) * 2 * wobble });
    if (outline.smooth) {
      const [a, b, c] = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
      const n = outline.points.length;
      passes.push(
        smoothPath(
          outline.points.map((p, i) => {
            const t = (i / n) * Math.PI * 2;
            return { x: p.x + Math.sin(t + a) * wobble, y: p.y + Math.sin(t * 2 + b) * wobble * 0.7 + Math.cos(t + c) * wobble * 0.5 };
          }),
          true,
        ),
      );
    } else {
      passes.push(roundedPath(outline.points.map(jitter), stroke * 2, true));
    }
    for (const line of outline.inner) passes.push(roundedPath(line.map(jitter), stroke, false));
  }
  return passes.join("");
}

function spread(points: Vec[], axis: number): number {
  const v = points.map((p) => (axis ? p.y : p.x));
  return Math.max(...v) - Math.min(...v);
}

export function cleanPath(outline: Outline): string {
  const main = outline.smooth ? smoothPath(outline.points, true) : polyPath(outline.points, true);
  return main + outline.inner.map((l) => polyPath(l, false)).join("");
}

export interface DashedLine {
  d: string;
  array?: string;
  offset?: number;
}

/** Fit whole dashes into a length, so that lines never end on a stray crumb. */
export function fitDash(length: number, stroke: number, dash: Dash, closed: boolean): Pick<DashedLine, "array" | "offset"> {
  if (dash !== "dashed" && dash !== "dotted") return {};
  const dotted = dash === "dotted";
  const target = dotted ? stroke * 2.3 : stroke * 4.5;
  const count = Math.max(closed ? 3 : 1, Math.round(length / target));
  const period = length / count;
  // A line that has only just begun has no room for a gap; it may not be negative.
  if (dotted) return { array: `0.01 ${f(Math.max(0, period - 0.01))}`, offset: 0 };
  // Half a dash on each end makes corners solid.
  return { array: `${f(period / 2)} ${f(period / 2)}`, offset: Math.round(period * 25) / 100 };
}

export function pathLength(points: Vec[], closed: boolean): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += dist(points[i - 1], points[i]);
  if (closed && points.length > 1) total += dist(points[points.length - 1], points[0]);
  return total;
}

/** Break an outline into separately dashed lines, one per straight side. */
export function dashedLines(outline: Outline, stroke: number, dash: Dash): DashedLine[] {
  const line = (points: Vec[]): DashedLine => ({
    d: polyPath(points, false),
    ...fitDash(pathLength(points, false), stroke, dash, false),
  });
  const inner = outline.inner.map(line);
  if (outline.smooth) {
    return [{ d: smoothPath(outline.points, true), ...fitDash(pathLength(outline.points, true), stroke, dash, true) }, ...inner];
  }
  return [...outline.points.map((p, i) => line([p, outline.points[(i + 1) % outline.points.length]])), ...inner];
}

// ── Freehand ─────────────────────────────────────────────────────────────────

/** Fill path for a pen stroke with variable width. */
export function inkPath(points: InkPoint[], width: number, pen: boolean, finished: boolean): string {
  if (!moved(points)) return dot(points[0], width * 0.6);
  const outline = getStroke(points, {
    size: width * 1.35,
    thinning: pen ? 0.62 : 0.5,
    smoothing: 0.62,
    streamline: pen ? 0.5 : 0.42,
    simulatePressure: !pen,
    easing: (t) => Math.sin((t * Math.PI) / 2),
    last: finished,
  });
  return smoothPath(outline.map(([x, y]) => ({ x, y })), true);
}

/** Did the pen go anywhere at all? */
function moved(points: InkPoint[]): boolean {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    if (total >= 1) return true;
  }
  return false;
}

function dot([x, y]: InkPoint, r: number): string {
  return `M${f(x - r)},${f(y)}a${f(r)},${f(r)} 0 1,0 ${f(r * 2)},0a${f(r)},${f(r)} 0 1,0 ${f(-r * 2)},0Z`;
}

/** Centre line of a freehand stroke, for the highlighter and dashed strokes. */
export function centerPath(points: InkPoint[]): string {
  const p = points.map(([x, y]) => ({ x, y }));
  if (p.length === 1) return `M${f(p[0].x)},${f(p[0].y)}l0.01,0`;
  return smoothPath(p, false);
}

/** Taper for the laser: thin at the tail, full at the tip. A continued line has no tail. */
export function laserPath(points: InkPoint[], width: number, continued = false): string {
  if (points.length < 2) return points.length ? dot(points[0], width / 2) : "";
  const outline = getStroke(points, {
    size: width, thinning: 0, smoothing: 0.6, streamline: 0.4, simulatePressure: false,
    start: { taper: continued ? 0 : Math.min(120, points.length * 4), cap: true }, last: true,
  });
  return smoothPath(outline.map(([x, y]) => ({ x, y })), true);
}

// ── Arrows ───────────────────────────────────────────────────────────────────

export interface ArrowBody {
  points: Vec[];
  d: string;
  middle: Vec;
}

export function arrowBody(end: Vec, bend: number): ArrowBody {
  const start = { x: 0, y: 0 };
  const len = dist(start, end);
  const mid = mul(end, 0.5);
  if (Math.abs(bend) < 4 || len < 1) return { points: [start, end], d: polyPath([start, end], false), middle: mid };

  const normal = { x: -end.y / len, y: end.x / len };
  const middle = add(mid, mul(normal, bend));
  // Circle through start, middle and end.
  const r = (len * len) / (8 * Math.abs(bend)) + Math.abs(bend) / 2;
  const c = add(middle, mul(normal, -Math.sign(bend) * r));
  const from = Math.atan2(-c.y, -c.x);
  const half = Math.asin(Math.min(1, len / 2 / r));
  const sweep = (Math.abs(bend) > r ? 2 * Math.PI - 2 * half : 2 * half) * -Math.sign(bend);
  const n = Math.max(12, Math.min(64, Math.ceil((Math.abs(sweep) * r) / 8)));
  const points = Array.from({ length: n + 1 }, (_, i) => {
    const t = from + (sweep * i) / n;
    return { x: c.x + Math.cos(t) * r, y: c.y + Math.sin(t) * r };
  });
  points[n] = end;
  const large = Math.abs(sweep) > Math.PI ? 1 : 0;
  return { points, d: `M0,0A${f(r)},${f(r)} 0 ${large} ${sweep > 0 ? 1 : 0} ${f(end.x)},${f(end.y)}`, middle };
}

/** Walk along a polyline and return the point `length` away from its end. */
function pointBefore(points: Vec[], length: number): Vec {
  let left = length;
  for (let i = points.length - 1; i > 0; i--) {
    const d = dist(points[i], points[i - 1]);
    if (d >= left) return lerp(points[i], points[i - 1], left / d);
    left -= d;
  }
  return points[0];
}

export interface HeadPath {
  d: string;
  filled: boolean;
}

export function arrowHead(kind: ArrowShape["headEnd"], body: ArrowBody, atEnd: boolean, stroke: number): HeadPath | null {
  if (kind === "none") return null;
  const pts = atEnd ? body.points : [...body.points].reverse();
  const tip = pts[pts.length - 1];
  const total = pathLength(pts, false);
  const size = Math.min(total * 0.45, Math.max(12, stroke * 4.2));
  if (size < 1) return null;
  const back = pointBefore(pts, size);
  const dir = mul(sub(back, tip), 1 / (dist(back, tip) || 1));
  const at = (angle: number, k = 1) => add(tip, mul(rotate(dir, angle), size * k));
  switch (kind) {
    case "arrow":
      return { d: polyPath([at(0.52), tip, at(-0.52)], false), filled: false };
    case "triangle":
      return { d: polyPath([at(0.46), tip, at(-0.46)], true), filled: true };
    case "dot": {
      const r = size * 0.32;
      return { d: dot([tip.x, tip.y, 0], r), filled: true };
    }
    case "bar":
      return { d: polyPath([at(Math.PI / 2, 0.5), at(-Math.PI / 2, 0.5)], false), filled: false };
  }
}
