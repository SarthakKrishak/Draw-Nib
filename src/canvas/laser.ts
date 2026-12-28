// The laser pointer lives outside React: it redraws every frame and never
// becomes part of the drawing.
import type { InkPoint, Vec } from "../engine/types";
import { laserPath } from "../engine/paths";

interface Trail {
  points: InkPoint[];
  done: boolean;
}

const LINGER = 900;
const FADE = 500;

let trails: Trail[] = [];
let lastUsed = 0;
let frame = 0;
let svg: SVGSVGElement | null = null;

export function attach(el: SVGSVGElement | null): void {
  svg = el;
}

export function begin(p: Vec): void {
  trails.push({ points: [[p.x, p.y, 0.5]], done: false });
  wake();
}

export function extend(p: Vec): void {
  const t = trails[trails.length - 1];
  if (!t || t.done) return;
  const last = t.points[t.points.length - 1];
  if (Math.hypot(p.x - last[0], p.y - last[1]) > 1) t.points.push([p.x, p.y, 0.5]);
  wake();
}

export function end(): void {
  const t = trails[trails.length - 1];
  if (t) t.done = true;
  wake();
}

function wake(): void {
  lastUsed = performance.now();
  frame ||= requestAnimationFrame(tick);
}

function tick(now: number): void {
  frame = 0;
  // Several strokes in a row stay together until you pause, then fade as one.
  const busy = trails.some((t) => !t.done);
  const idle = busy ? 0 : now - lastUsed;
  if (idle > LINGER + FADE) trails = [];
  if (svg) {
    svg.style.opacity = String(1 - Math.max(0, idle - LINGER) / FADE);
    const d = trails.map((t) => laserPath(t.points, 7)).join("");
    const core = trails.map((t) => laserPath(t.points, 3)).join("");
    svg.innerHTML = d ? `<path class="glow" d="${d}"/><path class="beam" d="${d}"/><path class="core" d="${core}"/>` : "";
  }
  if (trails.length && !busy) frame = requestAnimationFrame(tick);
}
