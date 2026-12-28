// Native cursors drawn as small SVGs. Unlike a DOM element that follows the
// mouse, a real cursor has no lag.
import type { Styles, Tool } from "../engine/types";
import { MARKER, STROKE, ink, marker } from "../engine/palette";
import type { Corner } from "../engine/transform";

const url = (svg: string, size: number, fallback: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${-size / 2} ${-size / 2} ${size} ${size}">${svg}</svg>`,
  )}") ${size / 2} ${size / 2}, ${fallback}`;

function disc(diameter: number, fill: string, opacity = 1): string {
  const r = Math.max(3, diameter / 2);
  const size = Math.ceil(r * 2 + 8);
  return url(
    `<circle r="${r + 1.75}" fill="none" stroke="#000" stroke-opacity=".35"/><circle r="${r + 0.75}" fill="none" stroke="#fff" stroke-width="1.5"/><circle r="${r}" fill="${fill}" fill-opacity="${opacity}"/>`,
    size, "crosshair",
  );
}

const memo = new Map<string, string>();
const cached = (key: string, make: () => string) => {
  let v = memo.get(key);
  if (!v) memo.set(key, (v = make()));
  return v;
};

export function toolCursor(tool: Tool, styles: Styles, onBlack: boolean): string {
  switch (tool) {
    case "select": return "default";
    case "text": return "text";
    case "draw": {
      const color = ink(styles.color, onBlack);
      return cached(`d${color}${styles.size}`, () => disc(STROKE[styles.size] * 1.35, color));
    }
    case "highlight": {
      const color = marker(styles.highlightColor);
      return cached(`h${color}${styles.size}`, () => disc(MARKER[styles.size], color, 0.45));
    }
    case "eraser": return cached("e", () => disc(12, "#fff", 0.25));
    case "laser": return cached("l", () => disc(8, "#ff2b2b"));
    default: return "crosshair";
  }
}

const TURN: Record<Corner, number> = { nw: 0, ne: 90, se: 180, sw: 270 };

export function rotateCursor(corner: Corner, rotation: number): string {
  const deg = (Math.round((TURN[corner] + (rotation * 180) / Math.PI) / 15) * 15) % 360;
  return cached(`r${deg}`, () => {
    const arc = "M-6 4.5A9 9 0 0 1 4.5 -6M-9 1.5L-6.2 5.2L-2.4 2.6M1.6 -9L5.2 -6.2L2.6 -2.4";
    return url(
      `<g transform="rotate(${deg})" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${arc}" stroke="#fff" stroke-width="4.5"/><path d="${arc}" stroke="#1d1d1d" stroke-width="2"/></g>`,
      26, "grab",
    );
  });
}
