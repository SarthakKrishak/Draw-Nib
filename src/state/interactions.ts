// What the pointer does on the canvas. Each press starts one interaction,
// which then owns the pointer until it is released or cancelled.
import type { ArrowShape, DrawShape, Geo, GeoShape, HighlightShape, InkPoint, NoteShape, Shape, TextShape, Vec } from "../engine/types";
import { isTextual } from "../engine/types";
import { NOTE_SIZE, geometry, shapeAt, surrounds, sweeps, toLocal, touchesBox } from "../engine/geometry";
import type { Handle } from "../engine/transform";
import { bendTo, frameCenter, frameToPage, pageToFrame, resize, rotateAround, selectionFrame, translate } from "../engine/transform";
import { boxFrom, contains, dist, snapAngle, sub } from "../engine/vec";
import { STROKE, TEXT_SIZE, LINE_HEIGHT } from "../engine/palette";
import * as laser from "../canvas/laser";
import {
  change, finishShape, getSelected, getShapes, newId, record, removeShapes, select, setShapes, startEditing, stopEditing, updateShape, useNib,
} from "./store";

export interface Press {
  point: Vec;
  pressure: number;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  pen: boolean;
}

export interface Interaction {
  move(p: Press, all: Press[]): void;
  up(p: Press): void;
  cancel(): void;
}

const get = useNib.getState;
const set = useNib.setState;

/** How far the mouse may slip during a click. */
const SLOP = 4;
/** How close to a line counts as touching it. */
const MARGIN = 6;
const ERASER = 5;

const base = () => {
  const { styles } = get();
  return { id: newId(), rotation: 0, opacity: styles.opacity, color: styles.color, size: styles.size };
};

function finishCreating(id: string, before: Shape[]): void {
  finishShape(id);
  record(before);
  if (!get().prefs.keepTool) set({ tool: "select", selected: [id] });
}

// ── Freehand ─────────────────────────────────────────────────────────────────

function drawInk(p: Press, type: "draw" | "highlight"): Interaction {
  const { styles } = get();
  const before = getShapes();
  const origin = p.point;
  const at = (q: Press): InkPoint => [q.point.x - origin.x, q.point.y - origin.y, q.pen ? q.pressure : 0.5];
  const shared = { ...base(), x: origin.x, y: origin.y, points: [at(p)] };
  const shape: DrawShape | HighlightShape =
    type === "highlight"
      ? { ...shared, type, color: styles.highlightColor }
      : { ...shared, type, pen: p.pen, closed: false, dash: styles.dash, fill: styles.fill };
  setShapes([...before, shape]);

  let points = shape.points;
  /** While Shift is held, a straight line runs from here to the pointer. */
  let pinned: InkPoint[] | null = null;

  return {
    move(q, all) {
      if (q.shift) {
        pinned ??= points;
        const from = pinned[pinned.length - 1];
        const to = q.ctrl ? q.point : snapAngle({ x: from[0] + origin.x, y: from[1] + origin.y }, q.point);
        points = [...pinned, [to.x - origin.x, to.y - origin.y, from[2]]];
      } else {
        pinned = null;
        const next = points.slice();
        for (const e of all) {
          const last = next[next.length - 1];
          const n = at(e);
          if (Math.hypot(n[0] - last[0], n[1] - last[1]) >= 0.75) next.push(n);
        }
        points = next;
      }
      updateShape(shape.id, (s) => ({ ...s, points }) as Shape);
    },
    up() {
      if (type === "draw" && points.length > 8) {
        const [a, z] = [points[0], points[points.length - 1]];
        const xs = points.map((v) => v[0]);
        const ys = points.map((v) => v[1]);
        const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        if (size > 30 && Math.hypot(a[0] - z[0], a[1] - z[1]) < Math.max(14, STROKE[shape.size] * 3)) {
          updateShape(shape.id, (s) => ({ ...s, closed: true }) as Shape);
        }
      }
      finishShape(shape.id);
      record(before);
    },
    cancel: () => setShapes(before),
  };
}

// ── Eraser and laser ─────────────────────────────────────────────────────────

function erase(p: Press): Interaction {
  let last = p.point;
  const sweep = (to: Vec) => {
    const { erasing } = get();
    const found = getShapes().filter((s) => !erasing.includes(s.id) && sweeps(s, last, to, ERASER));
    if (found.length) set({ erasing: [...erasing, ...found.map((s) => s.id)] });
    last = to;
  };
  sweep(p.point);
  return {
    move: (_, all) => all.forEach((q) => sweep(q.point)),
    up() {
      removeShapes(get().erasing);
      set({ erasing: [] });
    },
    cancel: () => set({ erasing: [] }),
  };
}

function shine(p: Press): Interaction {
  laser.begin(p.point);
  return { move: (_, all) => all.forEach((q) => laser.extend(q.point)), up: laser.end, cancel: laser.end };
}

// ── Shapes ───────────────────────────────────────────────────────────────────

function drawGeo(p: Press): Interaction {
  const { styles } = get();
  const before = getShapes();
  const shape: GeoShape = {
    ...base(), type: "geo", geo: styles.geo, x: p.point.x, y: p.point.y, w: 1, h: 1,
    dash: styles.dash, fill: styles.fill, font: styles.font, align: styles.align, text: "", seed: Math.floor(Math.random() * 1e9),
  };
  let live = false;
  return {
    move(q) {
      if (!live && dist(p.point, q.point) < SLOP) return;
      let { x: dx, y: dy } = sub(q.point, p.point);
      if (q.shift) {
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        dx = side * (Math.sign(dx) || 1);
        dy = side * (Math.sign(dy) || 1);
      }
      const from = q.alt ? { x: p.point.x - dx, y: p.point.y - dy } : p.point;
      const box = boxFrom(from, { x: p.point.x + dx, y: p.point.y + dy });
      const next = { ...shape, x: box.x, y: box.y, w: Math.max(1, box.w), h: Math.max(1, box.h) };
      if (live) updateShape(shape.id, () => next);
      else setShapes([...before, next]);
      live = true;
    },
    up() {
      if (live) finishCreating(shape.id, before);
    },
    cancel: () => setShapes(before),
  };
}

function drawArrow(p: Press, plain: boolean): Interaction {
  const { styles } = get();
  const before = getShapes();
  const shape: ArrowShape = {
    ...base(), type: "arrow", x: p.point.x, y: p.point.y, end: { x: 0, y: 0 }, bend: 0,
    headStart: plain ? "none" : styles.headStart, headEnd: plain ? "none" : styles.headEnd, dash: styles.dash,
  };
  let live = false;
  return {
    move(q) {
      if (!live && dist(p.point, q.point) < SLOP) return;
      const to = q.shift ? snapAngle(p.point, q.point) : q.point;
      const next = { ...shape, end: sub(to, p.point) };
      if (live) updateShape(shape.id, () => next);
      else setShapes([...before, next]);
      live = true;
    },
    up() {
      if (live) finishCreating(shape.id, before);
    },
    cancel: () => setShapes(before),
  };
}

function placeText(at: Vec): void {
  const { styles } = get();
  const before = getShapes();
  const shape: TextShape = {
    ...base(), type: "text", text: "", font: styles.font, align: styles.align, scale: 1, width: null,
    x: at.x, y: at.y - (TEXT_SIZE[styles.size] * LINE_HEIGHT) / 2,
  };
  setShapes([...before, shape]);
  if (!get().prefs.keepTool) set({ tool: "select" });
  startEditing(shape.id, before);
}

/** Pasted text: placed around a point, wrapped once it gets wide. */
export function addText(text: string, at: Vec): void {
  const { styles } = get();
  const draft: TextShape = { ...base(), type: "text", text, font: styles.font, align: "start", scale: 1, width: null, x: 0, y: 0 };
  const shape = geometry(draft).box.w > 600 ? { ...draft, width: 600 } : draft;
  const { w, h } = geometry(shape).box;
  change((all) => [...all, { ...shape, x: at.x - w / 2, y: at.y - h / 2 }]);
  set({ tool: "select", selected: [shape.id] });
  finishShape(shape.id);
}

function placeNote(p: Press): Interaction {
  const { styles } = get();
  const before = getShapes();
  const shape: NoteShape = {
    ...base(), type: "note", text: "", font: styles.font, align: styles.align, scale: 1, color: styles.noteColor,
    x: p.point.x - NOTE_SIZE / 2, y: p.point.y - NOTE_SIZE / 2,
  };
  setShapes([...before, shape]);
  return {
    move: (q) => updateShape(shape.id, () => translate(shape, sub(q.point, p.point))),
    up() {
      if (!get().prefs.keepTool) set({ tool: "select" });
      startEditing(shape.id, before);
    },
    cancel: () => setShapes(before),
  };
}

// ── Selecting and changing ───────────────────────────────────────────────────

function brush(p: Press, keep: string[]): Interaction {
  return {
    move(q) {
      const box = boxFrom(p.point, q.point);
      if (!get().brush && dist(p.point, q.point) < SLOP) return;
      const inside = getShapes().filter((s) => touchesBox(s, box)).map((s) => s.id);
      set({ brush: box, selected: [...new Set([...keep, ...inside])] });
    },
    up(q) {
      if (!get().brush && dist(p.point, q.point) < SLOP) {
        // A plain click inside a hollow shape selects it.
        const shape = shapeAt(getShapes(), p.point, MARGIN, true);
        if (shape) select(p.shift ? toggled(keep, shape.id) : [shape.id]);
      }
      set({ brush: null });
    },
    cancel: () => set({ brush: null, selected: keep }),
  };
}

const toggled = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

function drag(p: Press, clicked: Shape | null): Interaction {
  const before = getShapes();
  const originalSelection = get().selected;
  let moving = getSelected();
  let started = false;
  return {
    move(q) {
      if (!started) {
        if (dist(p.point, q.point) < SLOP) return;
        started = true;
        if (p.alt) {
          // Alt-drag leaves the original behind and moves a copy.
          moving = moving.map((s) => ({ ...s, id: newId() }));
          setShapes([...before, ...moving]);
          select(moving.map((s) => s.id));
        }
      }
      let d = sub(q.point, p.point);
      if (q.shift) d = Math.abs(d.x) > Math.abs(d.y) ? { x: d.x, y: 0 } : { x: 0, y: d.y };
      const moved = new Map(moving.map((s) => [s.id, translate(s, d)]));
      setShapes(getShapes().map((s) => moved.get(s.id) ?? s));
    },
    up() {
      if (started) return record(before);
      // Clicking one shape of a larger selection narrows it to that shape.
      const target = clicked ?? shapeAt(getShapes(), p.point, MARGIN, true);
      if (!p.shift) select(target ? [target.id] : []);
    },
    cancel() {
      setShapes(before);
      select(originalSelection);
    },
  };
}

function pickOrDrag(p: Press): Interaction {
  const { selected } = get();
  const shapes = getShapes();
  const hit = shapeAt(shapes, p.point, MARGIN);

  if (hit && p.shift) {
    select(toggled(selected, hit.id));
    return { move() {}, up() {}, cancel() {} };
  }
  if (hit) {
    if (!selected.includes(hit.id)) select([hit.id]);
    return drag(p, hit);
  }
  // Anywhere inside the selection box drags it, even over a hollow middle.
  const chosen = getSelected();
  const frame = selectionFrame(chosen);
  if (frame && !p.shift && contains(frame.box, pageToFrame(frame, p.point)) && (chosen.length > 1 || chosen[0].type !== "arrow")) {
    return drag(p, chosen.length === 1 && surrounds(chosen[0], p.point) ? chosen[0] : null);
  }
  if (!p.shift) select([]);
  return brush(p, p.shift ? selected : []);
}

export function startResize(handle: Handle): Interaction | null {
  const before = getShapes();
  const shapes = getSelected();
  const frame = selectionFrame(shapes);
  if (!frame) return null;
  return {
    move(q) {
      const next = new Map(resize(shapes, frame, handle, q.point, { keepAspect: q.shift, fromCenter: q.alt }).map((s) => [s.id, s]));
      setShapes(getShapes().map((s) => next.get(s.id) ?? s));
    },
    up: () => record(before),
    cancel: () => setShapes(before),
  };
}

export function startRotate(p: Press): Interaction | null {
  const before = getShapes();
  const shapes = getSelected();
  const frame = selectionFrame(shapes);
  if (!frame) return null;
  const pivot = frameCenter(frame);
  const angleTo = (v: Vec) => Math.atan2(v.y - pivot.y, v.x - pivot.x);
  const from = angleTo(p.point);
  return {
    move(q) {
      let angle = angleTo(q.point) - from;
      if (q.shift) {
        const step = Math.PI / 12;
        angle = Math.round((frame.rotation + angle) / step) * step - frame.rotation;
      }
      const next = new Map(shapes.map((s) => [s.id, rotateAround(s, pivot, angle)]));
      setShapes(getShapes().map((s) => next.get(s.id) ?? s));
    },
    up: () => record(before),
    cancel: () => setShapes(before),
  };
}

export type ArrowPart = "start" | "middle" | "end";

export function startArrowEdit(part: ArrowPart): Interaction | null {
  const before = getShapes();
  const shape = getSelected()[0];
  if (shape?.type !== "arrow") return null;
  const a = { x: shape.x, y: shape.y };
  const b = frameToPage({ box: { x: 0, y: 0, w: 0, h: 0 }, rotation: shape.rotation, origin: a }, shape.end);
  return {
    move(q) {
      if (part === "middle") {
        return updateShape(shape.id, (s) => ({ ...s, bend: bendTo(shape.end, toLocal(shape, q.point)) }) as Shape);
      }
      const fixed = part === "start" ? b : a;
      const p = q.shift ? snapAngle(fixed, q.point) : q.point;
      const [from, to] = part === "start" ? [p, b] : [a, p];
      // Keep the curve's proportions while its length changes.
      const k = dist(from, to) / (dist(a, b) || 1);
      updateShape(shape.id, () => ({ ...shape, rotation: 0, x: from.x, y: from.y, end: sub(to, from), bend: shape.bend * k }));
    },
    up: () => record(before),
    cancel: () => setShapes(before),
  };
}

function snip(p: Press): Interaction {
  return {
    move: (q) => set({ snip: boxFrom(p.point, q.point) }),
    up(q) {
      const box = boxFrom(p.point, q.point);
      set({ snip: null });
      if (box.w > 6 && box.h > 6) snipped?.(box);
    },
    cancel: () => set({ snip: null }),
  };
}

let snipped: ((box: { x: number; y: number; w: number; h: number }) => void) | null = null;
export const onSnip = (fn: typeof snipped): void => void (snipped = fn);

// ── Entry points ─────────────────────────────────────────────────────────────

export function press(p: Press, eraser: boolean): Interaction | null {
  const { tool, editing } = get();
  if (editing) {
    stopEditing();
    // The click that ends typing should not also place something new.
    if (tool !== "select") return null;
  }
  if (get().inkHidden && tool !== "laser" && tool !== "snip") set({ inkHidden: false });
  if (eraser) return erase(p);
  switch (tool) {
    case "select": return pickOrDrag(p);
    case "draw":
    case "highlight": return drawInk(p, tool);
    case "eraser": return erase(p);
    case "laser": return shine(p);
    case "geo": return drawGeo(p);
    case "arrow":
    case "line": return drawArrow(p, tool === "line");
    case "note": return placeNote(p);
    case "snip": return snip(p);
    case "text":
      return { move() {}, up: (q) => placeText(q.point), cancel() {} };
  }
}

export function doubleClick(point: Vec): void {
  if (get().tool !== "select") return;
  const shape = shapeAt(getShapes(), point, MARGIN, true);
  if (shape && isTextual(shape)) startEditing(shape.id);
  else if (!shape) placeText(point);
}

export function hover(point: Vec): void {
  const id = get().tool === "select" ? (shapeAt(getShapes(), point, MARGIN)?.id ?? null) : null;
  if (id !== get().hovered) set({ hovered: id });
}

export const chooseGeo = (geo: Geo): void => {
  set((s) => ({ styles: { ...s.styles, geo } }));
};
