// Things that once went wrong, so that they do not go wrong again.
import { beforeEach, describe, expect, it } from "vitest";

const memory = new Map<string, string>();
let writes = 0;
globalThis.localStorage = {
  getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { writes++; memory.set(k, v); }, removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(), key: () => null, length: 0,
} as Storage;

const store = await import("../src/state/store");
const { press, hover } = await import("../src/state/interactions");
const { handleKey, runNamed, run } = await import("../src/actions");
const { useNib, getShapes, undo, redo, setTool, setBoard, setStyle, startEditing, stopEditing, typeText } = store;

const at = (x: number, y: number, more = {}) => ({ point: { x, y }, pressure: 0.5, shift: false, alt: false, ctrl: false, pen: false, ...more });
const stroke = (from: [number, number], to: [number, number]) => {
  const i = press(at(...from), false)!;
  const end = at(...to);
  i.move(end, [end]);
  i.up(end);
};
const key = (k: string, more = {}) => handleKey({ key: k, code: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...more } as KeyboardEvent);
const write = (text: string) => {
  setTool("text");
  press(at(300, 300), false)!.up(at(300, 300));
  const id = useNib.getState().editing!;
  typeText(id, text);
  return id;
};
const page = () => store.pageOf(useNib.getState());
const initial = useNib.getState();
beforeEach(() => {
  const empty = () => ({ shapes: [], undo: [], redo: [] });
  useNib.setState({ ...initial, sheets: { desktop: empty(), board: empty() } }, true);
});

describe("deleting", () => {
  it("holding Delete removes the selection, and does not go on to clear the screen", () => {
    setTool("draw");
    stroke([0, 0], [50, 50]);
    stroke([100, 0], [150, 50]);
    setTool("select");
    store.select([getShapes()[0].id]);
    key("Delete");
    for (let i = 0; i < 5; i++) key("Delete", { repeat: true });
    expect(getShapes()).toHaveLength(1);
    key("Delete");
    expect(getShapes()).toHaveLength(0);
  });
  it("the bin button while typing ends the typing, so that Esc and the keys still work", () => {
    write("hello");
    run("delete");
    expect(getShapes()).toHaveLength(0);
    expect(useNib.getState().editing).toBeNull();
    undo();
    expect(getShapes()).toHaveLength(1);
  });
  it("deleting a text box that is still empty leaves no undo step", () => {
    setTool("text");
    press(at(10, 10), false)!.up(at(10, 10));
    run("delete");
    expect(useNib.getState().editing).toBeNull();
    expect(page().undo).toHaveLength(0);
  });
});

describe("undo while typing", () => {
  it("takes back the text only, not what was drawn before it as well", () => {
    setTool("draw");
    stroke([0, 0], [50, 50]);
    write("hello");
    runNamed("undo");
    expect(getShapes().map((s) => s.type)).toEqual(["draw"]);
    redo();
    expect(getShapes()).toHaveLength(2);
  });
});

describe("opening text without changing it", () => {
  it("is not an undo step, and keeps what can be redone", () => {
    const id = write("hello");
    stopEditing();
    setTool("draw");
    stroke([0, 0], [50, 50]);
    undo();
    const steps = page().undo.length;
    setTool("select");
    startEditing(id);
    stopEditing();
    expect(page().undo).toHaveLength(steps);
    redo();
    expect(getShapes()).toHaveLength(2);
  });
});

describe("quick style changes", () => {
  it("on different sheets are never one step", () => {
    setTool("geo");
    stroke([0, 0], [100, 100]);
    setBoard("white");
    stroke([0, 0], [100, 100]);
    setBoard("none");
    store.select([getShapes()[0].id]);
    setStyle({ opacity: 0.5 });
    setBoard("white");
    store.select([getShapes()[0].id]);
    setStyle({ opacity: 0.5 });
    undo();
    expect(getShapes()).toHaveLength(1);
    expect(getShapes()[0].opacity).toBe(1);
  });
});

describe("saving settings", () => {
  it("does not happen while the mouse moves, only when a setting changes", () => {
    setTool("draw");
    const i = press(at(0, 0), false)!;
    writes = 0;
    for (let n = 1; n < 200; n++) i.move(at(n * 3, n), [at(n * 3, n)]);
    i.up(at(600, 200));
    setTool("draw");
    hover({ x: 1, y: 1 });
    expect(writes).toBe(0);
    store.setPrefs({ halo: true });
    expect(writes).toBe(1);
    expect(JSON.parse(memory.get("nib")!)).toMatchObject({ version: 1, state: { tool: "draw", prefs: { halo: true } } });
  });
});

describe("the eraser", () => {
  it("skips far away shapes without missing any it touches", async () => {
    const { geometry, sweeps, toLocal } = await import("../src/engine/geometry");
    const { segmentDistance, insidePolygon } = await import("../src/engine/vec");
    const { GEOS } = await import("../src/engine/types");
    const base = { opacity: 1, color: "red", size: "m", dash: "draw", fill: "none", font: "draw", align: "middle", text: "", seed: 1 } as const;
    let seed = 7;
    const random = (lo: number, hi: number) => lo + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (hi - lo);
    let touched = 0;
    for (let n = 0; n < 4000; n++) {
      const s = { ...base, id: "g", type: "geo", geo: GEOS[n % GEOS.length], x: 0, y: 0, w: random(5, 200), h: random(5, 200), rotation: n % 3 ? random(-3, 3) : 0 } as const;
      const from = { x: random(-200, 200), y: random(-200, 200) };
      const to = { x: from.x + random(-80, 80), y: from.y + random(-80, 80) };
      // The slow way: measure against every line there is.
      const g = geometry(s);
      const [a, b] = [toLocal(s, from), toLocal(s, to)];
      const slow = g.lines.some((line, i) => line.some((c, k) => {
        const d = line[k + 1] ?? (i === 0 ? line[0] : c);
        return segmentDistance(a, b, c, d) <= g.reach + 5;
      })) || (g.solid && insidePolygon(b, g.lines[0]));
      expect(sweeps(s, from, to, 5)).toBe(slow);
      if (slow) touched++;
    }
    expect(touched).toBeGreaterThan(300);
  });
});

describe("paths", () => {
  it("a dotted line that has only just begun has no negative gap", async () => {
    const { fitDash } = await import("../src/engine/paths");
    expect(fitDash(0, 4, "dotted", false).array).toBe("0.01 0");
  });
  it("a very long stroke can be finished", () => {
    setTool("draw");
    const i = press(at(0, 0), false)!;
    const all = Array.from({ length: 200_000 }, (_, n) => at(n % 2000, Math.floor(n / 2000) * 5 + (n % 2)));
    i.move(all[all.length - 1], all);
    expect(() => i.up(all[all.length - 1])).not.toThrow();
    expect(page().undo).toHaveLength(1);
  });
});

describe("a screenshot of a whole monitor", () => {
  it("has exactly as many pixels as the monitor, at every scaling Windows offers", async () => {
    const { toPhysical } = await import("../src/native");
    const wrong: string[] = [];
    for (const k of [1, 1.1, 1.25, 1.3, 1.5, 1.75, 2, 2.25, 2.5, 3]) {
      globalThis.window = { devicePixelRatio: k } as Window & typeof globalThis;
      for (const size of [768, 1080, 1200, 1360, 1440, 1600, 1920, 2160, 2560, 3440, 3840]) {
        for (const start of [0, 1360, 1920, 2560]) {
          const box = toPhysical({ x: start / k, y: 0, w: size / k, h: size / k });
          if (box.x !== start || box.w !== size || box.h !== size) wrong.push(`${size} at ${start}, ${k}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("numbers in paths", () => {
  it("read the same as when they are simply rounded", async () => {
    const { f } = await import("../src/engine/paths");
    const wrong = [0, -0, 0.004, -0.004, 0.005, 1e7, -1e7, 1e21, Infinity, NaN, ...Array.from({ length: 80_001 }, (_, i) => (i - 40_000) / 100)]
      .filter((n) => f(n) !== String(Math.round(n * 100) / 100));
    expect(wrong).toEqual([]);
  });
});
