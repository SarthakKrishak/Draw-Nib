import { describe, expect, it } from "vitest";
import type { ArrowShape, DrawShape, GeoShape, NoteShape, Shape, TextShape } from "../src/engine/types";
import { GEOS } from "../src/engine/types";
import { geometry, hits, pageBox, pageCenter, pageCorners, shapeAt, sweeps, touchesBox } from "../src/engine/geometry";
import { bendTo, resize, rotateAround, selectionFrame } from "../src/engine/transform";
import { arrowBody, dashedLines, fitDash, geoOutline, inkPath, sketchPath } from "../src/engine/paths";
import { boxOf } from "../src/engine/vec";

const base = { rotation: 0, opacity: 1, color: "red", size: "m" } as const;
const geo = (p: Partial<GeoShape> = {}): GeoShape => ({
  ...base, id: "g", type: "geo", geo: "rectangle", x: 100, y: 100, w: 200, h: 100,
  dash: "draw", fill: "none", font: "draw", align: "middle", text: "", seed: 1, ...p,
});
const ink = (p: Partial<DrawShape> = {}): DrawShape => ({
  ...base, id: "d", type: "draw", x: 0, y: 0, points: [[0, 0, 0.5], [100, 0, 0.5]], pen: false, closed: false, dash: "draw", fill: "none", ...p,
});
const arrow = (p: Partial<ArrowShape> = {}): ArrowShape => ({
  ...base, id: "a", type: "arrow", x: 0, y: 0, end: { x: 100, y: 0 }, bend: 0, headStart: "none", headEnd: "arrow", dash: "draw", ...p,
});
const text = (p: Partial<TextShape> = {}): TextShape => ({
  ...base, id: "t", type: "text", x: 0, y: 0, text: "hello", font: "draw", align: "start", scale: 1, width: null, ...p,
});
const note = (p: Partial<NoteShape> = {}): NoteShape => ({ ...base, id: "n", type: "note", x: 0, y: 0, text: "", font: "draw", align: "middle", scale: 1, ...p });
const free = { keepAspect: false, fromCenter: false };
const frame = (s: Shape[]) => selectionFrame(s)!;
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 3);
  expect(a.y).toBeCloseTo(b.y, 3);
};

describe("hit testing", () => {
  it("hollow shapes are touched on their outline only", () => {
    expect(hits(geo(), { x: 100, y: 150 }, 6)).toBe(true);
    expect(hits(geo(), { x: 200, y: 150 }, 6)).toBe(false);
    expect(hits(geo({ fill: "semi" }), { x: 200, y: 150 }, 6)).toBe(true);
  });
  it("respects rotation", () => {
    const s = geo({ rotation: Math.PI / 2 }); // now spans x 0..100, y 100..300
    expect(hits(s, { x: 50, y: 300 }, 6)).toBe(true);
    expect(hits(s, { x: 300, y: 150 }, 6)).toBe(false);
  });
  it("prefers the topmost shape, then the smallest hollow one", () => {
    const big = geo({ id: "big", x: 0, y: 0, w: 500, h: 500 });
    const small = geo({ id: "small", x: 200, y: 200, w: 50, h: 50 });
    expect(shapeAt([small, big], { x: 225, y: 225 }, 4)).toBeNull();
    expect(shapeAt([small, big], { x: 225, y: 225 }, 4, true)?.id).toBe("small");
  });
  it("a fast eraser cannot jump over a line", () => {
    expect(sweeps(ink(), { x: 50, y: -200 }, { x: 50, y: 200 }, 5)).toBe(true);
    expect(sweeps(ink(), { x: 150, y: -200 }, { x: 150, y: 200 }, 5)).toBe(false);
  });
  it("a brush inside a hollow shape does not select it", () => {
    expect(touchesBox(geo(), { x: 150, y: 130, w: 20, h: 20 })).toBe(false);
    expect(touchesBox(geo({ fill: "solid" }), { x: 150, y: 130, w: 20, h: 20 })).toBe(true);
    expect(touchesBox(geo(), { x: 50, y: 130, w: 100, h: 20 })).toBe(true);
    expect(touchesBox(geo(), { x: 0, y: 0, w: 900, h: 900 })).toBe(true);
  });
  it("a single dot can be erased and selected", () => {
    const dot = ink({ points: [[0, 0, 0.5]], x: 10, y: 10 });
    expect(hits(dot, { x: 12, y: 10 }, 4)).toBe(true);
    expect(touchesBox(dot, { x: 0, y: 0, w: 20, h: 20 })).toBe(true);
  });
});

describe("resizing", () => {
  it("keeps the opposite corner where it is", () => {
    const [s] = resize([geo()], frame([geo()]), "se", { x: 500, y: 400 }, free) as GeoShape[];
    expect([s.x, s.y, s.w, s.h]).toEqual([100, 100, 400, 300]);
  });
  it("flips past the anchor without negative sizes", () => {
    const [s] = resize([geo()], frame([geo()]), "e", { x: 0, y: 0 }, free) as GeoShape[];
    expect(s.w).toBeCloseTo(100);
    expect(s.x).toBeCloseTo(0);
    expect(s.h).toBe(100);
  });
  it("keeps the anchor of a rotated shape", () => {
    const s = geo({ rotation: 0.7 });
    const [r] = resize([s], frame([s]), "se", { x: 300, y: 420 }, free);
    near(pageCorners(r)[0], pageCorners(s)[0]);
    near(pageCorners(r)[2], { x: 300, y: 420 });
  });
  it("from the centre leaves the centre alone", () => {
    const [r] = resize([geo()], frame([geo()]), "se", { x: 350, y: 260 }, { keepAspect: false, fromCenter: true });
    near(pageCenter(r), pageCenter(geo()));
  });
  it("keeps proportions with Shift", () => {
    const [r] = resize([geo()], frame([geo()]), "se", { x: 500, y: 110 }, { keepAspect: true, fromCenter: false }) as GeoShape[];
    expect(r.w / r.h).toBeCloseTo(2);
  });
  it("scales a group together", () => {
    const shapes = [geo({ id: "1", x: 0, y: 0, w: 100, h: 100 }), geo({ id: "2", x: 100, y: 100, w: 100, h: 100 })];
    const r = resize(shapes, frame(shapes), "se", { x: 400, y: 400 }, free) as GeoShape[];
    expect(boxOf(r.flatMap(pageCorners))).toEqual({ x: 0, y: 0, w: 400, h: 400 });
    near(r[1], { x: 200, y: 200 });
  });
  it("notes and text scale evenly and never vanish", () => {
    const [n] = resize([note()], frame([note()]), "se", { x: 400, y: 300 }, free) as NoteShape[];
    expect(n.scale).toBeCloseTo(2);
    const [tiny] = resize([text()], frame([text()]), "se", { x: 0.0001, y: 0.0001 }, free) as TextShape[];
    expect(tiny.scale).toBeGreaterThanOrEqual(0.149);
  });
  it("pulling the side of text sets its wrapping width", () => {
    const [t] = resize([text()], frame([text()]), "e", { x: 240, y: 0 }, free) as TextShape[];
    expect(t.width).toBeCloseTo(240);
    expect(t.scale).toBe(1);
  });
  it("survives a shape without height", () => {
    const flat = ink();
    const [r] = resize([flat], frame([flat]), "se", { x: 200, y: 50 }, free) as DrawShape[];
    expect(r.points.flat().every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(r.x) && Number.isFinite(r.y)).toBe(true);
  });
});

describe("rotating", () => {
  it("turns around the pivot", () => {
    const pivot = pageCenter(geo());
    const r = rotateAround(geo(), pivot, 1.1);
    near(pageCenter(r), pivot);
    expect(r.rotation).toBeCloseTo(1.1);
  });
});

describe("arrows", () => {
  it("bend passes through the middle handle, whichever way and however far", () => {
    for (const bend of [-300, -40, 40, 300]) {
      const body = arrowBody({ x: 100, y: 0 }, bend);
      near(body.points[0], { x: 0, y: 0 });
      near(body.points[body.points.length - 1], { x: 100, y: 0 });
      near(body.middle, { x: 50, y: bend });
      expect(Math.min(...body.points.map((p) => Math.hypot(p.x - 50, p.y - bend)))).toBeLessThan(6);
    }
  });
  it("dragging the middle handle gives that bend, and snaps flat near zero", () => {
    expect(bendTo({ x: 100, y: 0 }, { x: 50, y: 60 })).toBeCloseTo(60);
    expect(bendTo({ x: 100, y: 0 }, { x: 50, y: 3 })).toBe(0);
  });
  it("bounds include the curve", () => {
    expect(pageBox(arrow({ bend: 40 })).h).toBeGreaterThan(38);
  });
});

describe("paths", () => {
  it("every shape fills its box and draws without NaN", () => {
    for (const kind of GEOS) {
      for (const [w, h] of [[200, 100], [100, 200], [1, 1]]) {
        const o = geoOutline(kind, w, h);
        const box = boxOf(o.points);
        expect(box.x, kind).toBeGreaterThan(-w * 0.1 - 1);
        expect(box.x + box.w, kind).toBeLessThan(w * 1.1 + 1);
        expect(box.y + box.h, kind).toBeLessThan(h * 1.1 + 1);
        if (w > 1) expect(box.w, kind).toBeGreaterThan(w * 0.85);
        if (w > 1) expect(box.h, kind).toBeGreaterThan(h * 0.85);
        expect(sketchPath(o, 4, 7), kind).not.toMatch(/NaN|Infinity/);
        expect(dashedLines(o, 4, "dashed").map((l) => l.d + l.array).join(), kind).not.toMatch(/NaN|Infinity/);
      }
    }
  });
  it("wobble is stable for a seed", () => {
    const o = geoOutline("rectangle", 100, 100);
    expect(sketchPath(o, 4, 5)).toBe(sketchPath(o, 4, 5));
    expect(sketchPath(o, 4, 5)).not.toBe(sketchPath(o, 4, 6));
  });
  it("dashes always fit a whole number of times", () => {
    const { array } = fitDash(100, 4, "dashed", false);
    const [on, off] = array!.split(" ").map(Number);
    expect((100 / (on + off)) % 1).toBeLessThan(0.02);
  });
  it("a click without moving leaves a dot", () => {
    expect(inkPath([[0, 0, 0.5]], 4, false, true)).toContain("a");
    expect(geometry(ink({ points: [[5, 5, 0.5]] })).box).toEqual({ x: 5, y: 5, w: 0, h: 0 });
  });
});
