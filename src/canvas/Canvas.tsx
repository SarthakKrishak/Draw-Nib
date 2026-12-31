import { useEffect, useMemo, type PointerEvent as ReactPointerEvent } from "react";
import { doubleClick, hover, press, startArrowEdit, startResize, startRotate, type ArrowPart, type Interaction, type Press } from "../state/interactions";
import { dropFaded, getShapes, pageOf, useNib } from "../state/store";
import type { Handle } from "../engine/transform";
import type { Vec } from "../engine/types";
import { FADE_MS, ShapeView } from "./ShapeView";
import { Indicator, Selection } from "./Selection";
import { toolCursor } from "./cursors";
import * as laser from "./laser";

interface Active {
  id: number;
  interaction: Interaction;
  last: Press;
}

let active: Active | null = null;
let lastPen = 0;

/** Abandon whatever the pointer is doing. Returns false if it was idle. */
export function cancelInteraction(): boolean {
  if (!active) return false;
  const { interaction } = active;
  active = null;
  interaction.cancel();
  useNib.setState({ brush: null });
  return true;
}

/** Where the drawing starts, seen from the window. */
function origin(): Vec {
  const box = document.querySelector(".nib-canvas")?.getBoundingClientRect();
  return { x: box?.x ?? 0, y: box?.y ?? 0 };
}

/**
 * A pointer position relative to the drawing. In the app that is the same as
 * the window; on the website the drawing scrolls along with the page.
 */
export function toCanvas(e: { clientX: number; clientY: number }, from = origin()): Vec {
  return { x: e.clientX - from.x, y: e.clientY - from.y };
}

const toPress = (e: PointerEvent, from = origin()): Press => ({
  point: toCanvas(e, from),
  pressure: e.pressure,
  shift: e.shiftKey,
  alt: e.altKey,
  ctrl: e.ctrlKey,
  pen: e.pointerType === "pen",
});

/** Finish the current interaction where it was last seen. */
function settle(): void {
  const current = active;
  active = null;
  current?.interaction.up(current.last);
}

function begin(e: ReactPointerEvent<HTMLElement>): void {
  if (active) {
    // Another finger has to wait. The same pointer pressing again means that
    // Windows never told us it was released (Alt+Tab, a permission prompt).
    if (e.pointerId !== active.id) return;
    settle();
  }
  const { tool } = useNib.getState();
  const pen = e.pointerType === "pen";
  if (pen) lastPen = performance.now();
  // A palm resting on the screen while writing with a pen is not a finger.
  if (e.pointerType === "touch" && performance.now() - lastPen < 1500) return;

  // The right button and the back of a pen erase, whatever the tool.
  const eraser = tool !== "select" && tool !== "snip" && (e.button === 2 || e.button === 5);
  if (e.button !== 0 && !eraser) return;
  e.preventDefault(); // keeps focus where it is, and stops text selection

  const p = toPress(e.nativeEvent);
  const handle = (e.target as Element).closest<SVGElement>("[data-resize],[data-rotate],[data-arrow]")?.dataset;
  const interaction = handle?.resize
    ? startResize(handle.resize as Handle)
    : handle?.arrow
      ? startArrowEdit(handle.arrow as ArrowPart)
      : handle && "rotate" in handle
        ? startRotate(p)
        : press(p, eraser);
  if (!interaction) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  active = { id: e.pointerId, interaction, last: p };
}

function move(e: ReactPointerEvent): void {
  // A fast mouse reports many positions at once; the page did not move between them.
  const from = origin();
  const p = toPress(e.nativeEvent, from);
  if (!active) return hover(p.point);
  if (e.pointerId !== active.id) return;
  const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
  active.last = p;
  active.interaction.move(p, events.length ? events.map((x) => toPress(x, from)) : [p]);
}

function finish(e: ReactPointerEvent, commit: boolean): void {
  if (!active || e.pointerId !== active.id) return;
  const { interaction } = active;
  active = null;
  if (commit) interaction.up(toPress(e.nativeEvent));
  else interaction.cancel();
}

export function Canvas() {
  const drawing = useNib((s) => s.drawing);
  const tool = useNib((s) => s.tool);
  const styles = useNib((s) => s.styles);
  const board = useNib((s) => s.board);
  const shapes = useNib((s) => pageOf(s).shapes);
  const editing = useNib((s) => s.editing);
  const erasing = useNib((s) => s.erasing);
  const hidden = useNib((s) => s.inkHidden);
  const onBlack = board === "black";
  const touched = useMemo(() => new Set(erasing), [erasing]);

  // Shift, Alt and Ctrl take effect at once, without waiting for a mouse move.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || !["Shift", "Alt", "Control"].includes(e.key)) return;
      e.preventDefault();
      active.last = { ...active.last, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey };
      active.interaction.move(active.last, []);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, []);

  useEffect(() => {
    if (!drawing) cancelInteraction();
  }, [drawing]);

  useFading();

  return (
    <div
      className="nib-canvas"
      data-drawing={drawing || undefined}
      style={{ cursor: toolCursor(tool, styles, onBlack) }}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onLostPointerCapture={(e) => active?.id === e.pointerId && settle()}
      onDoubleClick={(e) => doubleClick(toCanvas(e))}
    >
      {board !== "none" && <div className="nib-board" data-board={board} />}
      <div className="nib-shapes" data-hidden={hidden || undefined}>
        {shapes.map((s) => (
          <ShapeView key={s.id} shape={s} onBlack={onBlack} editing={editing === s.id} erasing={touched.has(s.id)} />
        ))}
      </div>
      <svg className="nib-laser" ref={laser.attach} />
      <Overlays />
    </div>
  );
}

/** Everything that helps with editing but is not part of the drawing. */
function Overlays() {
  const show = useNib((s) => s.drawing && !s.capturing && !s.inkHidden);
  const tool = useNib((s) => s.tool);
  const shapes = useNib((s) => pageOf(s).shapes);
  const selected = useNib((s) => s.selected);
  const hovered = useNib((s) => s.hovered);
  const editing = useNib((s) => s.editing);
  const brush = useNib((s) => s.brush);
  const snip = useNib((s) => s.snip);
  const capturing = useNib((s) => s.capturing);

  const ids = useMemo(() => new Set(selected), [selected]);
  const chosen = ids.size ? shapes.filter((s) => ids.has(s.id)) : [];
  const pointed = hovered && !ids.has(hovered) ? shapes.find((s) => s.id === hovered) : null;
  return (
    <>
      <svg className="nib-overlay">
        {show && tool === "select" && pointed && <Indicator shape={pointed} />}
        {show && chosen.length > 0 && (tool === "select" || editing) && <Selection shapes={chosen} busy={!!editing || !!brush} />}
        {show && brush && <rect className="nib-brush" x={brush.x} y={brush.y} width={brush.w} height={brush.h} />}
      </svg>
      {tool === "snip" && !capturing && (
        <div className="nib-snip" data-empty={!snip || undefined} style={snip ? { left: snip.x, top: snip.y, width: snip.w, height: snip.h } : undefined} />
      )}
    </>
  );
}

/** Remove fading ink once its animation has finished. */
function useFading(): void {
  const next = useNib((s) => pageOf(s).shapes.reduce((t, x) => Math.min(t, x.fadeAt ?? Infinity), Infinity));
  useEffect(() => {
    if (next === Infinity) return;
    const timer = setTimeout(() => {
      const now = Date.now() - FADE_MS;
      if (getShapes().some((s) => s.fadeAt && s.fadeAt <= now)) dropFaded(now);
    }, Math.max(0, next + FADE_MS + 20 - Date.now()));
    return () => clearTimeout(timer);
  }, [next]);
}
