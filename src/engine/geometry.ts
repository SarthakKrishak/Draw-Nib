import type { Box, GeoShape, InkPoint, NoteShape, Shape, TextShape, Vec } from "./types";
import { LABEL_SIZE, MARKER, STROKE, TEXT_SIZE } from "./palette";
import { measureText } from "./measure";
import { arrowBody, geoOutline } from "./paths";
import { add, boxOf, center, corners, distToSegment, insidePolygon, overlaps, rotate, segmentDistance, segmentsCross, sub } from "./vec";

export const NOTE_SIZE = 200;
export const NOTE_PADDING = 16;
export const LABEL_PADDING = 12;

export interface Geometry {
  /** Bounds in the shape's own, unrotated space. */
  box: Box;
  /** The lines you can touch, in the same space. */
  lines: Vec[][];
  /** Bounds of those lines; some outlines bulge a little out of their box. */
  extent: Box;
  /** The first line is a closed outline. */
  closed: boolean;
  /** Touching the inside counts too. */
  solid: boolean;
  /** Half the visible stroke width. */
  reach: number;
}

export function textFontSize(s: TextShape): number {
  return TEXT_SIZE[s.size] * s.scale;
}

export function noteFontSize(s: NoteShape): number {
  return LABEL_SIZE[s.size];
}

/** Note height before its scale is applied. */
export function noteHeight(s: NoteShape): number {
  const text = measureText(s.text, s.font, noteFontSize(s), NOTE_SIZE - NOTE_PADDING * 2);
  return Math.max(NOTE_SIZE, text.h + NOTE_PADDING * 2);
}

export function labelHeight(s: GeoShape, width = s.w): number {
  if (!s.text) return 0;
  return measureText(s.text, s.font, LABEL_SIZE[s.size], Math.max(20, width - LABEL_PADDING * 2)).h + LABEL_PADDING * 2;
}

const cache = new WeakMap<Shape, Geometry>();

/** Shapes are never mutated, so their geometry can be cached by identity. */
export function geometry(s: Shape): Geometry {
  let g = cache.get(s);
  if (!g) cache.set(s, (g = compute(s)));
  return g;
}

function rect(w: number, h: number): Geometry {
  const box = { x: 0, y: 0, w, h };
  return { box, lines: [corners(box)], extent: box, closed: true, solid: true, reach: 0 };
}

const inkLines = new WeakMap<InkPoint[], { line: Vec[]; box: Box }>();

/**
 * The points of a freehand stroke. Moving, recolouring or fading a stroke keeps
 * its list of points, so this is worked out once per stroke.
 */
export function inkLine(points: InkPoint[]): { line: Vec[]; box: Box } {
  let found = inkLines.get(points);
  if (!found) {
    const line = points.map(([x, y]) => ({ x, y }));
    inkLines.set(points, (found = { line, box: boxOf(line) }));
  }
  return found;
}

function compute(s: Shape): Geometry {
  switch (s.type) {
    case "draw":
    case "highlight": {
      const { line, box } = inkLine(s.points);
      const closed = s.type === "draw" && s.closed;
      return {
        box,
        lines: [line],
        extent: box,
        closed,
        solid: s.type === "draw" && closed && s.fill !== "none",
        reach: (s.type === "draw" ? STROKE[s.size] : MARKER[s.size]) / 2,
      };
    }
    case "geo": {
      const o = geoOutline(s.geo, s.w, s.h);
      const lines = [o.points, ...o.inner];
      return {
        box: { x: 0, y: 0, w: s.w, h: s.h },
        lines,
        extent: boxOf(lines.flat()),
        closed: true,
        solid: s.fill !== "none",
        reach: STROKE[s.size] / 2,
      };
    }
    case "arrow": {
      const { points } = arrowBody(s.end, s.bend);
      const box = boxOf(points);
      return { box, lines: [points], extent: box, closed: false, solid: false, reach: STROKE[s.size] / 2 };
    }
    case "text": {
      const m = measureText(s.text, s.font, textFontSize(s), s.width);
      return rect(Math.max(8, s.width ?? m.w), m.h);
    }
    case "note":
      return rect(NOTE_SIZE * s.scale, noteHeight(s) * s.scale);
  }
}

// ── Page space ───────────────────────────────────────────────────────────────

export const toPage = (s: Shape, p: Vec): Vec => add(rotate(p, s.rotation), s);
export const toLocal = (s: Shape, p: Vec): Vec => rotate(sub(p, s), -s.rotation);

export const pageCorners = (s: Shape): Vec[] => corners(geometry(s).box).map((p) => toPage(s, p));
export const pageCenter = (s: Shape): Vec => toPage(s, center(geometry(s).box));

export function pageBox(s: Shape): Box {
  if (!s.rotation) {
    const b = geometry(s).box;
    return { ...b, x: b.x + s.x, y: b.y + s.y };
  }
  return boxOf(geometry(s).lines.flat().map((p) => toPage(s, p)));
}

export function unionBox(shapes: Shape[]): Box | null {
  if (!shapes.length) return null;
  return boxOf(shapes.flatMap((s) => corners(pageBox(s))));
}

// ── Hit testing ──────────────────────────────────────────────────────────────

const segments = function* (line: Vec[], closed: boolean): Generator<[Vec, Vec]> {
  if (line.length === 1) yield [line[0], line[0]];
  for (let i = 1; i < line.length; i++) yield [line[i - 1], line[i]];
  if (closed && line.length > 2) yield [line[line.length - 1], line[0]];
};

/** Is the point on the shape's ink (or inside it, when it is filled)? */
export function hits(s: Shape, point: Vec, margin: number): boolean {
  const g = geometry(s);
  const p = toLocal(s, point);
  const reach = g.reach + margin;
  if (p.x < g.box.x - reach || p.y < g.box.y - reach || p.x > g.box.x + g.box.w + reach || p.y > g.box.y + g.box.h + reach) return false;
  if (g.solid && insidePolygon(p, g.lines[0])) return true;
  if (s.type === "geo" && s.text && inLabel(s, p)) return true;
  return g.lines.some((line, i) => {
    for (const [a, b] of segments(line, g.closed && i === 0)) if (distToSegment(p, a, b) <= reach) return true;
    return false;
  });
}

function inLabel(s: GeoShape, p: Vec): boolean {
  const m = measureText(s.text, s.font, LABEL_SIZE[s.size], Math.max(20, s.w - LABEL_PADDING * 2));
  return Math.abs(p.x - s.w / 2) <= m.w / 2 && Math.abs(p.y - s.h / 2) <= m.h / 2;
}

/** Is the point anywhere inside the outline, filled or not? */
export function surrounds(s: Shape, point: Vec): boolean {
  const g = geometry(s);
  return g.closed && insidePolygon(toLocal(s, point), g.lines[0]);
}

/** Does the eraser, moving from a to b, touch the shape? */
export function sweeps(s: Shape, from: Vec, to: Vec, margin: number): boolean {
  if (hits(s, to, margin)) return true;
  const g = geometry(s);
  const a = toLocal(s, from);
  const b = toLocal(s, to);
  const reach = g.reach + margin;
  // Most shapes are nowhere near the eraser; do not go through all their points.
  const { x, y, w, h } = g.extent;
  if (Math.max(a.x, b.x) < x - reach || Math.min(a.x, b.x) > x + w + reach || Math.max(a.y, b.y) < y - reach || Math.min(a.y, b.y) > y + h + reach) return false;
  return g.lines.some((line, i) => {
    for (const [c, d] of segments(line, g.closed && i === 0)) if (segmentDistance(a, b, c, d) <= reach) return true;
    return false;
  });
}

/** Does a selection brush touch the shape? Hollow shapes need their ink touched. */
export function touchesBox(s: Shape, box: Box): boolean {
  if (!overlaps(pageBox(s), box)) return false;
  const g = geometry(s);
  const frame = corners(box);
  return g.lines.some((line, i) => {
    const page = line.map((p) => toPage(s, p));
    if (page.some((p) => insidePolygon(p, frame))) return true;
    if (g.solid && i === 0 && insidePolygon(frame[0], page)) return true;
    for (const [a, b] of segments(page, g.closed && i === 0)) {
      for (let k = 0; k < 4; k++) if (segmentsCross(a, b, frame[k], frame[(k + 1) % 4])) return true;
    }
    return false;
  });
}

/** The topmost shape at a point. With `inside`, hollow shapes count as well. */
export function shapeAt(shapes: Shape[], point: Vec, margin: number, inside = false): Shape | null {
  for (let i = shapes.length - 1; i >= 0; i--) if (hits(shapes[i], point, margin)) return shapes[i];
  if (!inside) return null;
  // Of all the hollow shapes around the point, the smallest is the best guess.
  let best: Shape | null = null;
  let area = Infinity;
  for (const s of shapes) {
    if (!surrounds(s, point)) continue;
    const { w, h } = geometry(s).box;
    if (w * h <= area) [best, area] = [s, w * h];
  }
  return best;
}
