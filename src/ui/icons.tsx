import type { LucideIcon } from "lucide-react";
import { Cloud, Eraser, Highlighter, MousePointer2, MoveUpRight, Pencil, Slash, StickyNote, Type, WandSparkles } from "lucide-react";
import type { ReactNode } from "react";
import type { Dash, Fill, Geo, Head } from "../engine/types";
import type { ToolId } from "../actions";
import { arrowBody, arrowHead, cleanPath, geoOutline } from "../engine/paths";

const TOOLS: Partial<Record<ToolId, LucideIcon>> = {
  select: MousePointer2, draw: Pencil, highlight: Highlighter, eraser: Eraser, laser: WandSparkles,
  arrow: MoveUpRight, line: Slash, text: Type, note: StickyNote,
};

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

const WIDE: Partial<Record<Geo, [number, number]>> = { pill: [15, 9], rhombus: [15, 11] };

/** Shape icons are drawn by the same code that draws the shapes. */
export function GeoIcon({ geo }: { geo: Geo }) {
  // Except this one: its bumps would be smaller than a pixel.
  if (geo === "cloud") return <Cloud strokeWidth={1.6} aria-hidden />;
  const [w, h] = WIDE[geo] ?? [14, 14];
  return (
    <Glyph>
      <path transform={`translate(${(20 - w) / 2} ${(20 - h) / 2})`} d={cleanPath(geoOutline(geo, w, h))} />
    </Glyph>
  );
}

export function ToolIcon({ id }: { id: ToolId }) {
  const Icon = TOOLS[id];
  return Icon ? <Icon strokeWidth={1.6} absoluteStrokeWidth={false} aria-hidden /> : <GeoIcon geo={id as Geo} />;
}

export const FILL_ICONS: Record<Fill, ReactNode> = {
  none: <Glyph><rect x="4" y="4" width="12" height="12" rx="2" strokeDasharray="2.4 2.4" /></Glyph>,
  semi: <Glyph><rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor" fillOpacity=".18" /></Glyph>,
  solid: <Glyph><rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor" fillOpacity=".55" /></Glyph>,
  pattern: <Glyph><rect x="4" y="4" width="12" height="12" rx="2" /><path d="M4.6 10.5l6-6M5 15.4L15.4 5M9.6 15.6l6-6" strokeWidth="1.1" /></Glyph>,
};

export const DASH_ICONS: Record<Dash, ReactNode> = {
  draw: <Glyph><path d="M16.3 10.4a6.3 6.3 0 1 1-2.1-5.1" strokeWidth="2.2" /><path d="M14.2 5.3c1.5 1.2 2.3 3.2 2.1 5.1" strokeWidth="1.1" /></Glyph>,
  dashed: <Glyph><circle cx="10" cy="10" r="6.2" strokeWidth="1.7" strokeDasharray="3.6 2.89" /></Glyph>,
  dotted: <Glyph><circle cx="10" cy="10" r="6.2" strokeWidth="1.9" strokeDasharray=".01 3.24" /></Glyph>,
  solid: <Glyph><circle cx="10" cy="10" r="6.2" strokeWidth="1.7" /></Glyph>,
};

export function HeadIcon({ head, start }: { head: Head; start?: boolean }) {
  const body = arrowBody({ x: 14, y: 0 }, 0);
  const tip = arrowHead(head, body, !start, 1.5);
  return (
    <Glyph>
      <g transform="translate(3 10) scale(1)">
        <path d={body.d} />
        {tip && <path d={tip.d} fill={tip.filled ? "currentColor" : "none"} />}
      </g>
    </Glyph>
  );
}

export function NibIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden>
      <g transform="rotate(45 10 10)" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 17.6C9 15 6.8 12.8 6.8 10c0-2 .8-3.3 1.2-5h4c.4 1.7 1.2 3 1.2 5 0 2.8-2.2 5-3.2 7.6Z" />
        <path d="M10 17v-6.2M7.8 2.4h4.4" />
        <circle cx="10" cy="9.8" r=".9" fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
}
