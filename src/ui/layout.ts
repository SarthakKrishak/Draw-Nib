// Turns the monitor list (physical pixels) into CSS pixels, and works out
// where the toolbar goes.
import type { Box, Vec } from "../engine/types";
import type { Monitor } from "../native";
import type { Dock, Edge } from "../state/store";
import { contains } from "../engine/vec";

const css = (b: Box): Box => {
  const k = window.devicePixelRatio;
  return { x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k };
};

/** The monitor the toolbar lives on; it may have been unplugged since. */
export function homeMonitor(s: { monitors: Monitor[]; prefs: { dock: Dock } }): Monitor | null {
  return s.monitors[s.prefs.dock.monitor] ?? s.monitors.find((m) => m.primary) ?? s.monitors[0] ?? null;
}

const whole = (): Box => ({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight });

export function homeBox(s: Parameters<typeof homeMonitor>[0]): Box {
  const m = homeMonitor(s);
  return m ? css(m.bounds) : whole();
}

export function homeWork(s: Parameters<typeof homeMonitor>[0]): Box {
  const m = homeMonitor(s);
  return m ? css(m.work) : whole();
}

/**
 * The window has one scale, but monitors may differ. This makes the interface
 * the size it should be on the monitor it is shown on.
 */
export const uiScale = (m: Monitor | null): number => (m ? m.scale / window.devicePixelRatio : 1);

/**
 * Where the toolbar docks when its centre is dragged to `p`: always the
 * nearest edge of the monitor under the pointer.
 */
export function dockAt(monitors: Monitor[], p: Vec, current: Dock): Dock {
  const found = monitors.findIndex((m) => contains(css(m.bounds), p));
  const monitor = found < 0 ? current.monitor : found;
  const work = monitors[monitor] ? css(monitors[monitor].work) : whole();
  const x = (p.x - work.x) / work.w;
  const y = (p.y - work.y) / work.h;
  const away: Record<Edge, number> = { left: x * work.w, right: (1 - x) * work.w, top: y * work.h, bottom: (1 - y) * work.h };
  const edge = (Object.keys(away) as Edge[]).reduce((a, b) => (away[b] < away[a] ? b : a));
  const along = edge === "top" || edge === "bottom" ? x : y;
  const length = edge === "top" || edge === "bottom" ? work.w : work.h;
  // The middle of an edge is slightly sticky.
  const at = Math.abs(along - 0.5) * length < 20 ? 0.5 : Math.max(0, Math.min(1, along));
  return { monitor, edge, at };
}

/** Offset along the edge that keeps a toolbar of this length fully visible. */
export function dockOffset(at: number, length: number, size: number, margin: number): number {
  return Math.max(margin, Math.min(length - size - margin, at * length - size / 2));
}
