import { beforeEach, describe, expect, it } from "vitest";

const memory = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(), key: () => null, length: 0,
} as Storage;

const store = await import("../src/state/store");
const { press } = await import("../src/state/interactions");
const { dockAt, dockOffset } = await import("../src/ui/layout");
const { readCombo } = await import("../src/ui/Shortcuts");
const { runNamed } = await import("../src/actions");
const { useNib, getShapes, undo, redo, setTool, setStyle, clearAll, setBoard, setDrawing, typeText, stopEditing, restore } = store;

const at = (x: number, y: number, more = {}) => ({ point: { x, y }, pressure: 0.5, shift: false, alt: false, ctrl: false, pen: false, ...more });
const stroke = (from: [number, number], to: [number, number], more = {}) => {
  const i = press(at(...from, more), false)!;
  const end = at(...to, more);
  i.move(end, [end]);
  i.up(end);
};
const initial = useNib.getState();
beforeEach(() => {
  const empty = () => ({ shapes: [], undo: [], redo: [] });
  useNib.setState({ ...initial, sheets: { desktop: empty(), board: empty() } }, true);
});

describe("history", () => {
  it("undoes and redoes one stroke at a time", () => {
    setTool("draw");
    stroke([0, 0], [50, 50]);
    stroke([100, 0], [150, 50]);
    expect(getShapes()).toHaveLength(2);
    undo();
    expect(getShapes()).toHaveLength(1);
    undo();
    undo();
    expect(getShapes()).toHaveLength(0);
    redo();
    redo();
    expect(getShapes()).toHaveLength(2);
  });
  it("a cancelled stroke leaves no trace", () => {
    setTool("draw");
    const i = press(at(0, 0), false)!;
    i.move(at(50, 50), [at(50, 50)]);
    i.cancel();
    expect(getShapes()).toHaveLength(0);
    expect(store.pageOf(useNib.getState()).undo).toHaveLength(0);
  });
  it("clearing the screen can be undone", () => {
    setTool("draw");
    stroke([0, 0], [50, 50]);
    clearAll();
    expect(getShapes()).toHaveLength(0);
    undo();
    expect(getShapes()).toHaveLength(1);
  });
  it("dragging a style slider is a single step", () => {
    setTool("geo");
    stroke([0, 0], [100, 100]);
    setTool("select");
    useNib.setState({ selected: [getShapes()[0].id] });
    for (const opacity of [0.9, 0.8, 0.7]) setStyle({ opacity });
    expect(getShapes()[0].opacity).toBe(0.7);
    undo();
    expect(getShapes()[0].opacity).toBe(1);
  });
});

describe("sheets", () => {
  it("the board has its own drawings, and leaving it brings the desktop back", () => {
    setTool("draw");
    stroke([0, 0], [50, 50]);
    setBoard("white");
    expect(getShapes()).toHaveLength(0);
    stroke([0, 0], [50, 50]);
    stroke([0, 0], [50, 50]);
    setBoard("black");
    expect(getShapes()).toHaveLength(2);
    setDrawing(false);
    expect(useNib.getState().board).toBe("none");
    expect(getShapes()).toHaveLength(1);
  });
});

describe("tools", () => {
  it("clicking with a shape tool, without dragging, draws nothing", () => {
    setTool("geo");
    stroke([10, 10], [11, 11]);
    setTool("arrow");
    stroke([10, 10], [11, 11]);
    expect(getShapes()).toHaveLength(0);
  });
  it("the tool stays, unless told otherwise", () => {
    setTool("arrow");
    stroke([0, 0], [100, 0]);
    expect(useNib.getState().tool).toBe("arrow");
    store.setPrefs({ keepTool: false });
    stroke([0, 0], [100, 0]);
    expect(useNib.getState().tool).toBe("select");
    expect(useNib.getState().selected).toHaveLength(1);
  });
  it("erases what it crosses, and only when lifted", () => {
    setTool("draw");
    stroke([0, 0], [100, 0]);
    stroke([0, 200], [100, 200]);
    const i = press(at(50, -50), true)!;
    i.move(at(50, 50), [at(50, 50)]);
    expect(getShapes()).toHaveLength(2);
    expect(useNib.getState().erasing).toHaveLength(1);
    i.up(at(50, 50));
    expect(getShapes()).toHaveLength(1);
  });
  it("empty text disappears without an undo step", () => {
    setTool("text");
    press(at(10, 10), false)!.up(at(10, 10));
    expect(useNib.getState().editing).toBeTruthy();
    stopEditing();
    expect(getShapes()).toHaveLength(0);
    expect(store.pageOf(useNib.getState()).undo).toHaveLength(0);
  });
  it("typed text is one undo step", () => {
    setTool("text");
    press(at(10, 10), false)!.up(at(10, 10));
    const id = useNib.getState().editing!;
    typeText(id, "a");
    typeText(id, "ab");
    stopEditing();
    expect(getShapes()).toHaveLength(1);
    undo();
    expect(getShapes()).toHaveLength(0);
  });
  it("alt-drag copies, and Shift-click adds to the selection", () => {
    setTool("geo");
    stroke([0, 0], [100, 100]);
    setTool("select");
    stroke([0, 50], [200, 50], { alt: true });
    expect(getShapes().map((s) => s.x)).toEqual([0, 200]);
    press(at(0, 50, { shift: true }), false)!.up(at(0, 50, { shift: true }));
    expect(useNib.getState().selected).toHaveLength(2);
  });
  it("highlighter and notes keep their own colour", () => {
    setTool("highlight");
    setStyle({ color: "pink" });
    const { styles } = useNib.getState();
    expect([styles.highlightColor, styles.color]).toEqual(["pink", "red"]);
  });
});

describe("hotkeys", () => {
  it("each tool hotkey starts drawing with that tool, straight from any app", () => {
    const tools = { pen: "draw", highlighter: "highlight", eraser: "eraser", arrow: "arrow", rectangle: "geo", text: "text", laser: "laser" };
    for (const [action, tool] of Object.entries(tools)) {
      setDrawing(false);
      runNamed(action);
      expect(useNib.getState(), action).toMatchObject({ drawing: true, tool });
    }
  });
  it("every default is unique", () => {
    const keys = Object.values(store.HOTKEYS).map((h) => h.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("the whole toolbar is on screen from the start", () => {
    expect(restore(null).prefs.collapse).toBe(false);
  });
});

describe("fading ink", () => {
  it("vanishes for good, history included", () => {
    store.setPrefs({ fade: 2 });
    setTool("draw");
    stroke([0, 0], [100, 0]);
    expect(getShapes()[0].fadeAt).toBeGreaterThan(Date.now());
    store.dropFaded(Date.now() + 5000);
    expect(getShapes()).toHaveLength(0);
    undo();
    redo();
    expect(getShapes()).toHaveLength(0);
  });
});

describe("settings", () => {
  it("replaces damaged values with defaults", () => {
    const r = restore({ tool: "snip", styles: { color: "nope", size: 7, opacity: 40 }, prefs: { fade: "x", dock: { edge: "middle" }, hotkeys: { clear: "" } } });
    expect(r.tool).toBe("draw");
    expect(r.styles).toMatchObject({ color: "red", size: "m", opacity: 1 });
    expect(r.prefs.dock).toEqual({ monitor: 0, edge: "bottom", at: 0.5 });
    expect(r.prefs.hotkeys.clear).toBe("");
    expect(r.prefs.hotkeys["toggle-draw"]).toBe("Ctrl+Shift+Space");
    expect(() => restore(null)).not.toThrow();
  });
  it("reads key combinations", () => {
    const key = (code: string, key: string, mods = {}) => readCombo({ code, key, ctrlKey: false, shiftKey: false, altKey: false, ...mods });
    expect(key("KeyD", "d", { ctrlKey: true, shiftKey: true })).toBe("Ctrl+Shift+D");
    expect(key("Space", " ", { altKey: true })).toBe("Alt+Space");
    expect(key("F9", "F9")).toBe("F9");
    expect(key("KeyD", "d")).toBeNull();
    expect(key("ControlLeft", "Control", { ctrlKey: true })).toBeNull();
  });
});

describe("docking", () => {
  const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
  const monitors = [
    { bounds: box(0, 0, 1920, 1080), work: box(0, 0, 1920, 1040), scale: 1.25, primary: true },
    { bounds: box(1920, 0, 1360, 768), work: box(1920, 0, 1360, 728), scale: 1, primary: false },
  ];
  globalThis.window = { devicePixelRatio: 1, innerWidth: 3280, innerHeight: 1080 } as Window & typeof globalThis;
  const dock = { monitor: 0, edge: "bottom", at: 0.5 } as const;
  it("goes to the nearest edge of the monitor under the pointer", () => {
    expect(dockAt(monitors, { x: 300, y: 1030 }, dock)).toMatchObject({ monitor: 0, edge: "bottom" });
    expect(dockAt(monitors, { x: 5, y: 500 }, dock)).toMatchObject({ monitor: 0, edge: "left" });
    expect(dockAt(monitors, { x: 2600, y: 20 }, dock)).toMatchObject({ monitor: 1, edge: "top", at: 0.5 });
  });
  it("stays put when the pointer is in a dead corner", () => {
    expect(dockAt(monitors, { x: 2500, y: 1000 }, dock).monitor).toBe(0);
  });
  it("never leaves the screen", () => {
    expect(dockOffset(0, 1000, 300, 8)).toBe(8);
    expect(dockOffset(1, 1000, 300, 8)).toBe(692);
    expect(dockOffset(0.5, 1000, 300, 8)).toBe(350);
  });
});
