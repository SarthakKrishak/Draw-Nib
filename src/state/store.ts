import { create } from "zustand";
import { createJSONStorage, persist, type PersistStorage } from "zustand/middleware";
import type { Box, Shape, Styles, TextualShape, Tool } from "../engine/types";
import { ALIGNS, COLORS, DASHES, FILLS, FONTS, GEOS, HEADS, SIZES, isTextual } from "../engine/types";
import { isHex } from "../engine/palette";
import { geometry, labelHeight } from "../engine/geometry";
import { add, rotate } from "../engine/vec";
import type { Monitor, Release } from "../native";
import { HOTKEYS, type HotkeyAction } from "./hotkeys";

export type Board = "none" | "white" | "black";
export type Edge = "bottom" | "top" | "left" | "right";
export type Theme = "system" | "light" | "dark";

/** The desktop and the board are separate sheets with their own history. */
type Sheet = "desktop" | "board";

interface Page {
  shapes: Shape[];
  undo: Shape[][];
  redo: Shape[][];
}

export interface Dock {
  /** Index into the monitor list. */
  monitor: number;
  edge: Edge;
  /** Position along that edge, from 0 to 1. */
  at: number;
}

export { HOTKEYS, type HotkeyAction };

export interface Prefs {
  theme: Theme;
  keepTool: boolean;
  collapse: boolean;
  showStyles: boolean;
  halo: boolean;
  saveShots: boolean;
  /** Seconds until ink fades, or 0 to keep it. */
  fade: number;
  dock: Dock;
  hotkeys: Record<HotkeyAction, string>;
  /** Look for new versions now and then. */
  updates: boolean;
  welcomed: boolean;
  /** The version that ran last, to notice when it changes. */
  version: string;
}

export interface Toast {
  id: number;
  title: string;
  body?: string;
  action?: { label: string; run: () => void };
  /** Turns the action into a proper button, with this one next to it. */
  later?: string;
  /** Out of 100. */
  progress?: number;
  /** Stays until it is dealt with. */
  sticky?: boolean;
  onClose?: () => void;
}

export interface State {
  sheets: Record<Sheet, Page>;
  selected: string[];
  editing: string | null;
  /** Shapes under the eraser, removed when it is lifted. */
  erasing: string[];
  hovered: string | null;
  brush: Box | null;
  snip: Box | null;

  drawing: boolean;
  tool: Tool;
  board: Board;
  inkHidden: boolean;
  ghost: boolean;
  /** The interface is hidden for a moment while the screen is captured. */
  capturing: boolean;
  /** Menus and dialogs that are open and need every click. */
  open: number;
  dialog: "shortcuts" | null;
  toasts: Toast[];
  refusedHotkeys: string[];
  /** A newer version that can be installed. */
  update: Release | null;
  monitors: Monitor[];

  styles: Styles;
  prefs: Prefs;
}

const blank = (): Page => ({ shapes: [], undo: [], redo: [] });

const STYLES: Styles = {
  color: "red",
  highlightColor: "yellow",
  noteColor: "yellow",
  opacity: 1,
  size: "m",
  fill: "none",
  dash: "draw",
  font: "draw",
  align: "middle",
  geo: "rectangle",
  headStart: "none",
  headEnd: "arrow",
};

const PREFS: Prefs = {
  theme: "system",
  keepTool: true,
  collapse: false,
  showStyles: true,
  halo: false,
  saveShots: true,
  fade: 0,
  dock: { monitor: 0, edge: "bottom", at: 0.5 },
  hotkeys: Object.fromEntries(Object.entries(HOTKEYS).map(([k, v]) => [k, v.keys])) as Prefs["hotkeys"],
  updates: true,
  welcomed: false,
  version: "",
};

const TOOLS: Tool[] = ["select", "draw", "highlight", "eraser", "laser", "arrow", "line", "text", "note", "geo"];

/** Saved settings may be old or damaged; keep only what still makes sense. */
export function restore(saved: unknown): Pick<State, "styles" | "prefs" | "tool"> {
  const from = (saved ?? {}) as { styles?: Partial<Styles>; prefs?: Partial<Prefs>; tool?: Tool };
  const s = from.styles ?? {};
  const p = from.prefs ?? {};
  const one = <T,>(value: unknown, allowed: readonly T[], other: T): T => (allowed.includes(value as T) ? (value as T) : other);
  const bool = (value: unknown, other: boolean) => (typeof value === "boolean" ? value : other);
  const num = (value: unknown, lo: number, hi: number, other: number) =>
    typeof value === "number" && value >= lo && value <= hi ? value : other;
  const color = (value: unknown, other: Styles["color"]) => (isHex(value) ? value : one(value, COLORS, other as "red"));
  return {
    tool: one(from.tool, TOOLS, "draw"),
    styles: {
      color: color(s.color, STYLES.color),
      highlightColor: color(s.highlightColor, STYLES.highlightColor),
      noteColor: color(s.noteColor, STYLES.noteColor),
      opacity: num(s.opacity, 0.1, 1, 1),
      size: one(s.size, SIZES, STYLES.size),
      fill: one(s.fill, FILLS, STYLES.fill),
      dash: one(s.dash, DASHES, STYLES.dash),
      font: one(s.font, FONTS, STYLES.font),
      align: one(s.align, ALIGNS, STYLES.align),
      geo: one(s.geo, GEOS, STYLES.geo),
      headStart: one(s.headStart, HEADS, STYLES.headStart),
      headEnd: one(s.headEnd, HEADS, STYLES.headEnd),
    },
    prefs: {
      theme: one(p.theme, ["system", "light", "dark"] as const, PREFS.theme),
      keepTool: bool(p.keepTool, PREFS.keepTool),
      collapse: bool(p.collapse, PREFS.collapse),
      showStyles: bool(p.showStyles, PREFS.showStyles),
      halo: bool(p.halo, PREFS.halo),
      saveShots: bool(p.saveShots, PREFS.saveShots),
      fade: num(p.fade, 0, 60, 0),
      dock: {
        monitor: num(p.dock?.monitor, 0, 16, 0),
        edge: one(p.dock?.edge, ["bottom", "top", "left", "right"] as const, "bottom"),
        at: num(p.dock?.at, 0, 1, 0.5),
      },
      hotkeys: Object.fromEntries(
        Object.entries(PREFS.hotkeys).map(([k, v]) => {
          const mine = p.hotkeys?.[k as HotkeyAction];
          return [k, typeof mine === "string" ? mine : v];
        }),
      ) as Prefs["hotkeys"],
      updates: bool(p.updates, PREFS.updates),
      welcomed: bool(p.welcomed, false),
      version: typeof p.version === "string" ? p.version : "",
    },
  };
}

type Saved = Pick<State, "styles" | "prefs" | "tool">;

/**
 * Settings are offered for saving after every change of any kind, which while
 * drawing means every mouse move. Only write them when they are different.
 */
function settingsStorage(): PersistStorage<Saved> | undefined {
  const disk = createJSONStorage<Saved>(() => localStorage);
  let last: Saved | null = null;
  return disk && {
    ...disk,
    setItem(name, value) {
      const { styles, prefs, tool } = value.state;
      if (last && last.styles === styles && last.prefs === prefs && last.tool === tool) return;
      last = value.state;
      return disk.setItem(name, value);
    },
  };
}

export const useNib = create<State>()(
  persist(
    (): State => ({
      sheets: { desktop: blank(), board: blank() },
      selected: [],
      editing: null,
      erasing: [],
      hovered: null,
      brush: null,
      snip: null,
      drawing: false,
      tool: "draw",
      board: "none",
      inkHidden: false,
      ghost: false,
      capturing: false,
      open: 0,
      dialog: null,
      toasts: [],
      refusedHotkeys: [],
      update: null,
      monitors: [],
      styles: STYLES,
      prefs: PREFS,
    }),
    {
      name: "nib",
      version: 1,
      storage: settingsStorage(),
      partialize: ({ styles, prefs, tool }): Saved => ({ styles, prefs, tool }),
      merge: (saved, state) => ({ ...state, ...restore(saved) }),
    },
  ),
);

const get = useNib.getState;
const set = (patch: Partial<State> | ((s: State) => Partial<State>)): void => void useNib.setState(patch);

// ── The current sheet ────────────────────────────────────────────────────────

const sheetOf = (s: State): Sheet => (s.board === "none" ? "desktop" : "board");
export const pageOf = (s: State): Page => s.sheets[sheetOf(s)];
export const getShapes = (): Shape[] => pageOf(get()).shapes;

const setPage = (patch: Partial<Page>) =>
  set((s) => ({ sheets: { ...s.sheets, [sheetOf(s)]: { ...pageOf(s), ...patch } } }));

/** Replace the shapes without touching the history (live dragging). */
export const setShapes = (shapes: Shape[]): void => setPage({ shapes });

const HISTORY = 200;
let lastMerge: { key: string; at: number } | null = null;

/** Shapes are never mutated, so the same objects in the same order are no change. */
const same = (a: Shape[], b: Shape[]): boolean => a === b || (a.length === b.length && a.every((s, i) => s === b[i]));

/** Make everything since `before` a single undo step. */
export function record(before: Shape[]): void {
  const page = pageOf(get());
  if (same(page.shapes, before)) return;
  setPage({ undo: [...page.undo, before].slice(-HISTORY), redo: [] });
  lastMerge = null;
}

/**
 * Change the shapes as one undo step. Quick repeats with the same `merge` key
 * (dragging the opacity slider, nudging with the arrow keys) stay one step.
 */
export function change(fn: (shapes: Shape[]) => Shape[], merge?: string): void {
  const before = getShapes();
  const after = fn(before);
  if (same(after, before)) return;
  setShapes(after);
  const now = Date.now();
  if (merge && lastMerge?.key === merge && now - lastMerge.at < 800) {
    lastMerge.at = now;
    return;
  }
  record(before);
  if (merge) lastMerge = { key: merge, at: now };
}

function step(from: "undo" | "redo", to: "undo" | "redo"): void {
  // Text that is still being typed becomes a step of its own first. Otherwise
  // undoing would take the step before it along.
  stopEditing();
  const page = pageOf(get());
  const next = page[from][page[from].length - 1];
  if (!next) return;
  lastMerge = null;
  setPage({ shapes: next, [from]: page[from].slice(0, -1), [to]: [...page[to], page.shapes] });
  const ids = new Set(next.map((s) => s.id));
  set((s) => ({ selected: s.selected.filter((id) => ids.has(id)), editing: null, inkHidden: false }));
}

export const undo = (): void => step("undo", "redo");
export const redo = (): void => step("redo", "undo");

// ── Shapes ───────────────────────────────────────────────────────────────────

export const newId = (): string => crypto.randomUUID();

export const updateShape = (id: string, fn: (s: Shape) => Shape): void =>
  setShapes(getShapes().map((s) => (s.id === id ? fn(s) : s)));

export const getSelected = (): Shape[] => {
  const { selected } = get();
  if (!selected.length) return [];
  const ids = new Set(selected);
  return getShapes().filter((s) => ids.has(s.id));
};

export const select = (ids: string[]): void => set({ selected: ids });

export function removeShapes(ids: string[]): void {
  if (!ids.length) return;
  const gone = new Set(ids);
  // Without this Nib would go on waiting for text in a shape that is not there.
  if (gone.has(get().editing ?? "")) stopEditing();
  change((shapes) => shapes.filter((s) => !gone.has(s.id)));
  set((s) => ({ selected: s.selected.filter((id) => !gone.has(id)), erasing: [], hovered: null }));
}

export function clearAll(): void {
  stopEditing();
  if (getShapes().length) change(() => []);
  set({ selected: [], editing: null, erasing: [], hovered: null });
}

/** Add copies of shapes, on top of everything else, and select them. */
export function insertCopies(shapes: Shape[], offset: number): void {
  if (!shapes.length) return;
  stopEditing();
  const copies = shapes.map((s) => ({ ...s, id: newId(), x: s.x + offset, y: s.y + offset }));
  change((all) => [...all, ...copies]);
  set({ selected: copies.map((s) => s.id), tool: "select" });
}

export function reorder(where: "front" | "back"): void {
  const { selected } = get();
  if (!selected.length) return;
  change((shapes) => {
    const mine = shapes.filter((s) => selected.includes(s.id));
    const rest = shapes.filter((s) => !selected.includes(s.id));
    return where === "front" ? [...rest, ...mine] : [...mine, ...rest];
  });
}

/** Called once a shape is finished; starts its countdown when ink fades. */
export function finishShape(id: string): void {
  const { fade } = get().prefs;
  if (fade) updateShape(id, (s) => ({ ...s, fadeAt: Date.now() + fade * 1000 }));
}

/** Drop ink that has faded, from the sheets and from their history. */
export function dropFaded(now: number): void {
  const keep = (list: Shape[]) => (list.some((s) => s.fadeAt && s.fadeAt <= now) ? list.filter((s) => !s.fadeAt || s.fadeAt > now) : list);
  set((s) => {
    const clean = (p: Page): Page => ({ shapes: keep(p.shapes), undo: p.undo.map(keep), redo: p.redo.map(keep) });
    const sheets = { desktop: clean(s.sheets.desktop), board: clean(s.sheets.board) };
    const alive = new Set(sheets[sheetOf(s)].shapes.map((x) => x.id));
    return { sheets, selected: s.selected.filter((id) => alive.has(id)) };
  });
}

// ── Text ─────────────────────────────────────────────────────────────────────

/** Growing text must not drift away from the side it is aligned to. */
export function keepAligned(before: TextualShape, after: TextualShape): TextualShape {
  if (after.type !== "text" || before.type !== "text" || after.width !== null) return after;
  const grown = geometry(after).box.w - geometry(before).box.w;
  const k = after.align === "start" ? 0 : after.align === "middle" ? 0.5 : 1;
  const p = add(after, rotate({ x: -grown * k, y: 0 }, after.rotation));
  return { ...after, x: p.x, y: p.y };
}

export function typeText(id: string, text: string): void {
  updateShape(id, (s) => {
    if (!isTextual(s)) return s;
    const next = { ...s, text } as TextualShape;
    if (next.type === "geo") next.h = Math.max(next.h, labelHeight(next));
    return keepAligned(s, next);
  });
}

let beforeEdit: Shape[] | null = null;

/** `before` is the undo point; pass it when the shape itself is brand new. */
export function startEditing(id: string, before = getShapes()): void {
  stopEditing();
  beforeEdit = before;
  // Fading ink waits until you are done with it.
  updateShape(id, (s) => (s.fadeAt ? { ...s, fadeAt: undefined } : s));
  set({ editing: id, selected: [id], hovered: null, inkHidden: false });
}

export function stopEditing(): void {
  const { editing } = get();
  if (!editing) return;
  const before = beforeEdit ?? getShapes();
  beforeEdit = null;
  const shape = getShapes().find((s) => s.id === editing);
  if (shape?.type === "text" && !shape.text.trim()) {
    // An empty text box is nothing. If it was never there, leave no trace.
    const rest = getShapes().filter((s) => s.id !== editing);
    const existed = before.some((s) => s.id === editing);
    setShapes(existed ? rest : before);
  } else if (shape) {
    finishShape(shape.id);
  }
  record(before);
  set((s) => ({ editing: null, selected: s.tool === "select" ? s.selected.filter((id) => getShapes().some((x) => x.id === id)) : [] }));
}

// ── Styles ───────────────────────────────────────────────────────────────────

function restyle(s: Shape, patch: Partial<Styles>): Shape {
  const next: Record<string, unknown> = { ...s };
  for (const [key, value] of Object.entries(patch)) if (key in s) next[key] = value;
  const after = next as unknown as Shape;
  if (after.type === "geo" && after.text) after.h = Math.max(after.h, labelHeight(after));
  return isTextual(after) && isTextual(s) ? keepAligned(s, after) : after;
}

/** Colour has a slot per kind of tool: ink, highlighter and notes. */
export function colorSlot(type: Tool | Shape["type"]): "color" | "highlightColor" | "noteColor" {
  return type === "highlight" ? "highlightColor" : type === "note" ? "noteColor" : "color";
}

/** Set a style for the next shape and for whatever is selected right now. */
export function setStyle(patch: Partial<Styles>): void {
  const { selected, editing, tool } = get();
  const ids = editing ? [editing] : selected;
  const next = { ...patch };
  if (patch.color) {
    const slots = new Set(ids.length ? getShapes().filter((s) => ids.includes(s.id)).map((s) => colorSlot(s.type)) : [colorSlot(tool)]);
    delete next.color;
    for (const slot of slots) next[slot] = patch.color;
  }
  set((s) => ({ styles: { ...s.styles, ...next } }));
  if (!ids.length) return;
  const apply = (shapes: Shape[]) => shapes.map((s) => (ids.includes(s.id) ? restyle(s, patch) : s));
  // While typing, the edit session already is one undo step.
  if (editing) setShapes(apply(getShapes()));
  else change(apply, `style:${Object.keys(patch).join()}`);
}

export const setPrefs = (patch: Partial<Prefs>): void => set((s) => ({ prefs: { ...s.prefs, ...patch } }));

// ── Modes ────────────────────────────────────────────────────────────────────

export function setTool(tool: Tool): void {
  stopEditing();
  set((s) => ({
    tool,
    drawing: true,
    hovered: null,
    erasing: [],
    snip: null,
    selected: tool === "select" ? s.selected : [],
    // Working on ink you cannot see makes no sense; the others leave it alone.
    inkHidden: tool === "laser" || tool === "snip" ? s.inkHidden : false,
  }));
}

export function setDrawing(on: boolean): void {
  lastMerge = null;
  if (on) return set((s) => ({ drawing: true, tool: s.tool === "snip" ? "draw" : s.tool }));
  stopEditing();
  // A board would hide the very apps you are going back to.
  set((s) => ({
    drawing: false, board: "none", selected: [], hovered: null, erasing: [], brush: null, snip: null,
    tool: s.tool === "snip" ? "draw" : s.tool,
  }));
}

export function setBoard(board: Board): void {
  stopEditing();
  // The other sheet has a history of its own.
  lastMerge = null;
  set((s) => ({ board, selected: [], hovered: null, erasing: [], drawing: board === "none" ? s.drawing : true, inkHidden: false }));
}

let toastId = 0;
/** Show a message, for good if `seconds` is Infinity. Returns its id. */
export function toast(t: Omit<Toast, "id" | "sticky">, seconds = 5): number {
  const id = ++toastId;
  const sticky = !Number.isFinite(seconds);
  set((s) => {
    // Three fit. Older ones make room, unless they are waiting for an answer.
    const passing = s.toasts.filter((x) => !x.sticky);
    const keep = new Set(passing.slice(Math.max(0, s.toasts.length - 2)));
    return { toasts: [...s.toasts.filter((x) => x.sticky || keep.has(x)), { ...t, id, sticky }] };
  });
  if (!sticky) setTimeout(() => dismiss(id), seconds * 1000);
  return id;
}
export const changeToast = (id: number, patch: Partial<Toast>): void =>
  set((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
export function dismiss(id: number): void {
  const gone = get().toasts.find((t) => t.id === id);
  if (!gone) return;
  set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  gone.onClose?.();
}
