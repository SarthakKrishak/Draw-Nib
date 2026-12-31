// Everything Nib can do, by name. Menus, buttons, keys, the tray icon and the
// global hotkeys all run these same actions.
import type { Box, Geo, Shape, Tool } from "./engine/types";
import { GEOS, SIZES, isTextual } from "./engine/types";
import { translate } from "./engine/transform";
import * as native from "./native";
import { cancelInteraction } from "./canvas/Canvas";
import { center } from "./engine/vec";
import { addText, chooseGeo, onSnip } from "./state/interactions";
import {
  change, clearAll, getSelected, getShapes, insertCopies, redo, removeShapes, reorder, select, setBoard, setDrawing, setPrefs, setStyle, setTool,
  startEditing, stopEditing, toast, undo, useNib,
} from "./state/store";
import { homeBox } from "./ui/layout";
import { checkForUpdates } from "./updates";

const get = useNib.getState;
const set = useNib.setState;

// ── Tools ────────────────────────────────────────────────────────────────────

/** Tools as the toolbar shows them: every geo shape is a tool of its own. */
export type ToolId = Exclude<Tool, "geo" | "snip"> | Geo;

export const TOOL_NAMES: Record<ToolId, { label: string; key?: string }> = {
  select: { label: "Select", key: "V" },
  draw: { label: "Draw", key: "D" },
  highlight: { label: "Highlight", key: "H" },
  eraser: { label: "Eraser", key: "E" },
  laser: { label: "Laser", key: "K" },
  arrow: { label: "Arrow", key: "A" },
  line: { label: "Line", key: "L" },
  text: { label: "Text", key: "T" },
  note: { label: "Note", key: "N" },
  rectangle: { label: "Rectangle", key: "R" },
  ellipse: { label: "Ellipse", key: "O" },
  triangle: { label: "Triangle" },
  diamond: { label: "Diamond" },
  hexagon: { label: "Hexagon" },
  pill: { label: "Pill" },
  rhombus: { label: "Rhombus" },
  star: { label: "Star" },
  cloud: { label: "Cloud" },
  heart: { label: "Heart" },
  "x-box": { label: "X box" },
  "check-box": { label: "Check box" },
  "arrow-left": { label: "Arrow left" },
  "arrow-up": { label: "Arrow up" },
  "arrow-down": { label: "Arrow down" },
  "arrow-right": { label: "Arrow right" },
};

const isGeo = (id: string): id is Geo => (GEOS as readonly string[]).includes(id);

export function pickTool(id: ToolId): void {
  if (isGeo(id)) {
    chooseGeo(id);
    setTool("geo");
  } else setTool(id);
}

// ── Clipboard ────────────────────────────────────────────────────────────────

let copied: Shape[] = [];
let copiedText = "";

export function copy(): boolean {
  const shapes = getSelected();
  if (!shapes.length) return false;
  copied = shapes.map((s) => ({ ...s, fadeAt: undefined }));
  return true;
}

const cut = () => {
  if (copy()) removeShapes(get().selected);
};

export const paste = () => {
  insertCopies(copied, 24);
  // Pasting twice should not stack the copies exactly.
  copied = copied.map((s) => translate(s, { x: 24, y: 24 }));
};

// ── Screenshots ──────────────────────────────────────────────────────────────

const painted = () =>
  new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 80))));

let shooting = false;
export async function shoot(area: Box): Promise<void> {
  if (shooting) return;
  shooting = true;
  stopEditing();
  set({ capturing: true });
  try {
    await painted();
    const { copied, path, unsaved } = await native.screenshot(area, get().prefs.saveShots);
    toast({
      title: copied ? "Screenshot copied" : "Screenshot saved",
      body: path ? `${copied ? "Also saved" : "It is"} in Pictures › Nib` : unsaved ?? undefined,
      action: path ? { label: "Show file", run: () => void native.showInFolder(path) } : undefined,
    });
  } catch (error) {
    toast({ title: "Screenshot failed", body: error instanceof Error ? error.message : String(error) }, 8);
  } finally {
    set({ capturing: false });
    shooting = false;
  }
}

/** Where to go back to once the region has been picked. */
let beforeSnip: { drawing: boolean; tool: Tool } | null = null;
const endSnip = () => {
  if (beforeSnip) set({ ...beforeSnip, snip: null });
  beforeSnip = null;
};
onSnip((area) => {
  endSnip();
  void shoot(area);
});

// ── Actions ──────────────────────────────────────────────────────────────────

const ACTIONS = {
  "toggle-draw": () => {
    if (get().tool === "snip") endSnip();
    setDrawing(!get().drawing);
  },
  "use-apps": () => setDrawing(false),
  // Straight to a tool from any app, also while the toolbar is hidden.
  pen: () => pickTool("draw"),
  highlighter: () => pickTool("highlight"),
  eraser: () => pickTool("eraser"),
  arrow: () => pickTool("arrow"),
  rectangle: () => pickTool("rectangle"),
  text: () => pickTool("text"),
  laser: () => pickTool("laser"),
  undo,
  redo,
  cut,
  copy: () => void copy(),
  paste,
  duplicate: () => insertCopies(getSelected(), 16),
  delete: () => removeShapes(get().selected),
  "select-all": () => {
    setTool("select");
    select(getShapes().map((s) => s.id));
  },
  front: () => reorder("front"),
  back: () => reorder("back"),
  clear: clearAll,
  "toggle-ink": () => {
    stopEditing();
    set((s) => ({ inkHidden: !s.inkHidden, selected: [] }));
  },
  "toggle-ghost": () => {
    const ghost = !get().ghost;
    set({ ghost });
    const keys = get().prefs.hotkeys["toggle-ghost"];
    if (ghost) toast({ title: "Toolbar hidden", body: keys ? `Press ${keys} to bring it back, or use the tray icon.` : "Use the tray icon to bring it back." });
  },
  "show-toolbar": () => set({ ghost: false }),
  whiteboard: () => setBoard(get().board === "white" ? "none" : "white"),
  blackboard: () => setBoard(get().board === "black" ? "none" : "black"),
  "no-board": () => setBoard("none"),
  snip: () => {
    if (get().tool === "snip") return endSnip();
    stopEditing();
    beforeSnip = { drawing: get().drawing, tool: get().tool };
    set({ tool: "snip", drawing: true, selected: [], hovered: null });
  },
  "shoot-screen": () => void shoot(homeBox(get())),
  shortcuts: () => set({ dialog: "shortcuts" }),
  update: () => void checkForUpdates(true),
  quit: () => void native.quit(),
} satisfies Record<string, () => void>;

export type Action = keyof typeof ACTIONS;

export function run(action: Action): void {
  cancelInteraction();
  ACTIONS[action]();
}

/** Actions that arrive from outside are only names until proven otherwise. */
export function runNamed(action: string): void {
  if (Object.hasOwn(ACTIONS, action)) run(action as Action);
}

// ── Keyboard ─────────────────────────────────────────────────────────────────

const TOOL_KEYS = new Map(Object.entries(TOOL_NAMES).flatMap(([id, t]) => (t.key ? [[t.key.toLowerCase(), id as ToolId]] : [])));
const CTRL_KEYS: Record<string, Action> = { z: "undo", y: "redo", a: "select-all", d: "duplicate" };
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function escape(): void {
  const { tool, selected } = get();
  if (cancelInteraction()) return;
  if (tool === "snip") return endSnip();
  if (tool === "select" && selected.length) return select([]);
  setDrawing(false);
}

/** Returns true when the key did something. */
export function handleKey(e: KeyboardEvent): boolean {
  const { drawing, open, dialog, editing, selected, tool } = get();
  if (!drawing || open || dialog || editing) return false;
  const key = e.key.toLowerCase();

  if (e.key === "Escape") return escape(), true;

  if (e.ctrlKey || e.metaKey) {
    if (key === "z" && e.shiftKey) return run("redo"), true;
    const action = CTRL_KEYS[key];
    if (action) return run(action), true;
    // Copy, cut and paste arrive as clipboard events. Everything else is a
    // browser shortcut (reload, print, find) that has no place here.
    return !["c", "x", "v", "shift", "control", "alt"].includes(key);
  }
  if (e.altKey) return false;

  if (key === "delete" || key === "backspace") {
    if (selected.length) run("delete");
    // Held a moment too long, the same key press must not clear everything else.
    else if (!e.repeat) run("clear");
    return true;
  }
  if (e.key === "Enter" && tool === "select") {
    const shape = getSelected()[0];
    if (selected.length === 1 && shape && isTextual(shape)) return startEditing(shape.id), true;
    return false;
  }
  if (e.key in ARROWS && selected.length) {
    const by = e.shiftKey ? 10 : 1;
    const [x, y] = ARROWS[e.key];
    change((shapes) => shapes.map((s) => (selected.includes(s.id) ? translate(s, { x: x * by, y: y * by }) : s)), "nudge");
    return true;
  }
  if (key === "]" || key === "[") {
    if (selected.length) return run(key === "]" ? "front" : "back"), true;
    const i = SIZES.indexOf(get().styles.size) + (key === "]" ? 1 : -1);
    if (SIZES[i]) setStyle({ size: SIZES[i] });
    return true;
  }
  // Holding one of these down would only make it flicker.
  if (e.repeat && ["q", "i", "?"].includes(key)) return true;
  if (key === "q") return setPrefs({ keepTool: !get().prefs.keepTool }), true;
  if (key === "i") return run("toggle-ink"), true;
  if (key === "?") return run("shortcuts"), true;

  const id = TOOL_KEYS.get(key);
  if (!id || e.shiftKey) return false;
  cancelInteraction();
  pickTool(id);
  return true;
}

export function installClipboard(): () => void {
  const typing = () => !!get().editing || !get().drawing || get().dialog !== null;
  const onCopy = (e: ClipboardEvent) => {
    if (typing() || !copy()) return;
    e.preventDefault();
    // Other apps get the words; Nib keeps the shapes themselves.
    copiedText = copied.flatMap((s) => (isTextual(s) && s.text ? [s.text] : [])).join("\n") || "Nib drawing";
    e.clipboardData?.setData("text/plain", copiedText);
    if (e.type === "cut") removeShapes(get().selected);
  };
  const onPaste = (e: ClipboardEvent) => {
    if (typing()) return;
    e.preventDefault();
    const text = e.clipboardData?.getData("text/plain").replace(/\r\n/g, "\n").trim() ?? "";
    // Text copied in another app since then wins over Nib's own shapes.
    if (text && text !== copiedText) addText(text, center(homeBox(get())));
    else if (copied.length) paste();
  };
  window.addEventListener("copy", onCopy);
  window.addEventListener("cut", onCopy);
  window.addEventListener("paste", onPaste);
  return () => {
    window.removeEventListener("copy", onCopy);
    window.removeEventListener("cut", onCopy);
    window.removeEventListener("paste", onPaste);
  };
}
