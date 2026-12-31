import { memo } from "react";
import type { Shape, Vec } from "../engine/types";
import { geometry, toPage } from "../engine/geometry";
import { arrowBody, polyPath, smoothPath } from "../engine/paths";
import { frameToPage, selectionFrame, type Corner, type Handle, type Side } from "../engine/transform";
import { corners } from "../engine/vec";
import { rotateCursor } from "./cursors";

const DIRECTION: Record<Handle, number> = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 };
const CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];

const resizeCursor = (h: Handle, rotation: number): string =>
  CURSORS[(((Math.round((DIRECTION[h] + (rotation * 180) / Math.PI) / 45) % 4) + 4) % 4)];

const outlines = new WeakMap<Vec[], { closed: boolean; d: string }>();

/** The outline in the shape's own space, kept for as long as its points are. */
function outlinePath(s: Shape): string {
  const { lines: [line], closed } = geometry(s);
  let found = outlines.get(line);
  if (found?.closed !== closed) {
    const curved = s.type === "draw" || s.type === "highlight" || s.type === "arrow";
    outlines.set(line, (found = { closed, d: curved ? smoothPath(line, closed) : polyPath(line, closed) }));
  }
  return found.d;
}

export const Indicator = memo(function Indicator({ shape }: { shape: Shape }) {
  const turn = shape.rotation ? ` rotate(${(shape.rotation * 180) / Math.PI})` : "";
  return <path className="nib-indicator" transform={`translate(${shape.x} ${shape.y})${turn}`} d={outlinePath(shape)} />;
});

export function Selection({ shapes, busy }: { shapes: Shape[]; busy: boolean }) {
  const frame = selectionFrame(shapes);
  if (!frame) return null;
  const only = shapes.length === 1 ? shapes[0] : null;

  if (only?.type === "arrow") {
    const { middle } = arrowBody(only.end, only.bend);
    const parts = [["start", { x: 0, y: 0 }], ["middle", middle], ["end", only.end]] as const;
    return (
      <>
        <Indicator shape={only} />
        {!busy && parts.map(([part, p]) => {
          const at = toPage(only, p);
          return (
            <g key={part} data-arrow={part} style={{ cursor: "grab" }}>
              <circle cx={at.x} cy={at.y} r={12} fill="transparent" pointerEvents="all" />
              <circle className="nib-handle" cx={at.x} cy={at.y} r={part === "middle" ? 4 : 5} />
            </g>
          );
        })}
      </>
    );
  }

  const [nw, ne, se, sw] = corners(frame.box).map((p) => frameToPage(frame, p));
  const points: Record<Corner, typeof nw> = { nw, ne, se, sw };
  const degrees = (frame.rotation * 180) / Math.PI;
  const sides: [Side, typeof nw, typeof nw][] = [["n", nw, ne], ["e", ne, se], ["s", se, sw], ["w", sw, nw]];
  const usable = (side: Side) => only?.type !== "note" && (only?.type !== "text" || side === "e" || side === "w");
  // Tiny shapes would disappear under four handles.
  const small = Math.max(frame.box.w, frame.box.h) < 20;
  const shown: Corner[] = small ? ["se"] : ["nw", "ne", "se", "sw"];

  return (
    <>
      {shapes.map((s) => <Indicator key={s.id} shape={s} />)}
      <path className="nib-frame" d={polyPath([nw, ne, se, sw], true)} />
      {!busy && (
        <>
          {shown.map((c) => (
            <circle key={`r${c}`} data-rotate cx={points[c].x} cy={points[c].y} r={24} fill="transparent" pointerEvents="all" style={{ cursor: rotateCursor(c, frame.rotation) }} />
          ))}
          {/* Keep the rotation areas from reaching inside the selection. */}
          <path d={polyPath([nw, ne, se, sw], true)} fill="transparent" pointerEvents="all" />
          {sides.filter(([side]) => usable(side) && !small).map(([side, a, b]) => (
            <line key={side} data-resize={side} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={10} pointerEvents="stroke" style={{ cursor: resizeCursor(side, frame.rotation) }} />
          ))}
          {shown.map((c) => (
            <g key={c} data-resize={c} transform={`translate(${points[c].x} ${points[c].y}) rotate(${degrees})`} style={{ cursor: resizeCursor(c, frame.rotation) }}>
              <rect x={-9} y={-9} width={18} height={18} fill="transparent" pointerEvents="all" />
              <rect className="nib-handle" x={-4} y={-4} width={8} height={8} />
            </g>
          ))}
        </>
      )}
    </>
  );
}
