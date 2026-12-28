import type { Box, Shape, Vec } from "./types";
import { geometry, toPage, unionBox } from "./geometry";
import { add, center, mul, rotate, sub } from "./vec";

/** The rectangle drawn around the selection. */
export interface Frame {
  box: Box;
  /** The box is rotated by this much around `origin`. */
  rotation: number;
  origin: Vec;
}

export type Corner = "nw" | "ne" | "se" | "sw";
export type Side = "n" | "e" | "s" | "w";
export type Handle = Corner | Side;

/** One shape keeps its own rotated frame; several share an upright one. */
export function selectionFrame(shapes: Shape[]): Frame | null {
  if (shapes.length === 1) {
    const s = shapes[0];
    return { box: geometry(s).box, rotation: s.rotation, origin: { x: s.x, y: s.y } };
  }
  const box = unionBox(shapes);
  return box && { box, rotation: 0, origin: { x: 0, y: 0 } };
}

export const frameToPage = (f: Frame, p: Vec): Vec => add(rotate(p, f.rotation), f.origin);
export const pageToFrame = (f: Frame, p: Vec): Vec => rotate(sub(p, f.origin), -f.rotation);
export const frameCenter = (f: Frame): Vec => frameToPage(f, center(f.box));

export const translate = <T extends Shape>(s: T, d: Vec): T => ({ ...s, x: s.x + d.x, y: s.y + d.y });

export function rotateAround(s: Shape, pivot: Vec, angle: number): Shape {
  const p = add(pivot, rotate(sub(s, pivot), angle));
  return { ...s, x: p.x, y: p.y, rotation: s.rotation + angle };
}

/** Text and notes only ever scale evenly. */
export const scalesEvenly = (s: Shape): boolean => s.type === "text" || s.type === "note";

/**
 * Scale a shape around its own origin. Boxes cannot have a negative size, so a
 * flipped one is moved instead; `shift` says by how much, in local space.
 */
function scaleLocal(s: Shape, sx: number, sy: number): { shape: Shape; shift: Vec } {
  const none = { x: 0, y: 0 };
  switch (s.type) {
    case "draw":
    case "highlight":
      return { shape: { ...s, points: s.points.map(([x, y, p]) => [x * sx, y * sy, p]) }, shift: none };
    case "arrow":
      return {
        shape: { ...s, end: { x: s.end.x * sx, y: s.end.y * sy }, bend: s.bend * Math.sqrt(Math.abs(sx * sy)) * Math.sign(sx * sy || 1) },
        shift: none,
      };
    case "geo": {
      const w = Math.max(1, Math.abs(s.w * sx));
      const h = Math.max(1, Math.abs(s.h * sy));
      return { shape: { ...s, w, h }, shift: { x: sx < 0 ? -w : 0, y: sy < 0 ? -h : 0 } };
    }
    case "text":
    case "note": {
      const k = Math.max(0.15 / s.scale, Math.min(Math.abs(sx), Math.abs(sy)));
      const next = { ...s, scale: s.scale * k } as typeof s;
      if (next.type === "text" && next.width !== null) next.width *= k;
      return { shape: next, shift: none };
    }
  }
}

/**
 * Drag a handle of the selection frame to `pointer` (page space). Always
 * computed from the shapes as they were when the drag began, so that rounding
 * never accumulates.
 */
export function resize(
  shapes: Shape[],
  frame: Frame,
  handle: Handle,
  pointer: Vec,
  opts: { keepAspect: boolean; fromCenter: boolean },
): Shape[] {
  const { box } = frame;
  const p = pageToFrame(frame, pointer);
  const west = handle.includes("w");
  const east = handle.includes("e");
  const north = handle.includes("n");
  const south = handle.includes("s");
  const mid = center(box);

  const anchor: Vec = opts.fromCenter
    ? mid
    : {
        x: west ? box.x + box.w : east ? box.x : mid.x,
        y: north ? box.y + box.h : south ? box.y : mid.y,
      };
  const from: Vec = { x: west ? box.x : box.x + box.w, y: north ? box.y : box.y + box.h };
  const safe = (n: number) => (Math.abs(n) < 0.001 ? 0.001 * (Math.sign(n) || 1) : n);
  let sx = west || east ? safe((p.x - anchor.x) / safe(from.x - anchor.x)) : 1;
  let sy = north || south ? safe((p.y - anchor.y) / safe(from.y - anchor.y)) : 1;

  // Pulling the side of a text box changes where its lines wrap.
  const only = shapes.length === 1 ? shapes[0] : null;
  if (only?.type === "text" && (handle === "e" || handle === "w")) {
    const width = Math.max(24, box.w * Math.abs(sx));
    const next: Shape = { ...only, width };
    const left = opts.fromCenter ? mid.x - width / 2 : handle === "w" ? box.x + box.w - width : box.x;
    const at = frameToPage(frame, { x: left, y: 0 });
    return [{ ...next, x: at.x, y: at.y }];
  }

  if (opts.keepAspect || shapes.some(scalesEvenly)) {
    if (handle.length === 1) {
      const k = Math.abs(west || east ? sx : sy);
      if (west || east) sy = k;
      else sx = k;
    } else {
      const k = Math.max(Math.abs(sx), Math.abs(sy));
      sx = k * Math.sign(sx);
      sy = k * Math.sign(sy);
    }
  }

  if (only) {
    const { shape, shift } = scaleLocal(only, sx, sy);
    // For evenly scaling shapes the real factor may have been clamped.
    const real = scalesEvenly(only) ? { x: geometry(shape).box.w / (box.w || 1), y: geometry(shape).box.h / (box.h || 1) } : { x: sx, y: sy };
    const origin = add({ x: anchor.x * (1 - real.x), y: anchor.y * (1 - real.y) }, shift);
    const at = frameToPage(frame, origin);
    return [{ ...shape, x: at.x, y: at.y }];
  }

  return shapes.map((s) => {
    const c = toPage(s, center(geometry(s).box));
    const moved = { x: anchor.x + (c.x - anchor.x) * sx, y: anchor.y + (c.y - anchor.y) * sy };
    const quarter = Math.abs(Math.sin(s.rotation * 2)) < 0.01;
    const sideways = quarter && Math.abs(Math.sin(s.rotation)) > 0.5;
    const even = Math.sqrt(Math.abs(sx * sy));
    const [lx, ly] = !quarter ? [even, even] : sideways ? [sy, sx] : [sx, sy];
    const { shape } = scaleLocal(s, lx, ly);
    const at = sub(moved, rotate(center(geometry(shape).box), s.rotation));
    return { ...shape, x: at.x, y: at.y };
  });
}

export const nudge = (shapes: Shape[], d: Vec): Shape[] => shapes.map((s) => translate(s, d));

/** New bend for an arrow whose middle handle is dragged to `p` (local space). */
export function bendTo(end: Vec, p: Vec): number {
  const len = Math.hypot(end.x, end.y) || 1;
  const normal = { x: -end.y / len, y: end.x / len };
  const d = sub(p, mul(end, 0.5));
  const bend = d.x * normal.x + d.y * normal.y;
  // Small bends snap flat, which makes a straight arrow easy to get back.
  return Math.abs(bend) < 8 ? 0 : bend;
}
