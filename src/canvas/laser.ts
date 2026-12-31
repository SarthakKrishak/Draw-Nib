// The laser pointer lives outside React: it redraws every frame and never
// becomes part of the drawing.
import type { InkPoint, Vec } from "../engine/types";
import { laserPath } from "../engine/paths";

interface Trail {
  points: InkPoint[];
  done: boolean;
  /** Carries on from the trail before it, so it has no tail of its own. */
  continued: boolean;
  /** One path per layer, once it has been drawn. */
  paths: SVGPathElement[];
  /** Nothing changed since it was drawn. */
  drawn: boolean;
}

const LINGER = 900;
const FADE = 500;
/**
 * Somebody may hold the button and circle things for minutes. A trail that gets
 * this long is left as it is and continued by a new one, so that a frame never
 * takes longer than the last piece does.
 */
const LONG = 400;
/** The pieces overlap by a few points, which hides the seam. */
const OVERLAP = 16;

const LAYERS = [["glow", 7], ["beam", 7], ["core", 3]] as const;
const NS = "http://www.w3.org/2000/svg";

let trails: Trail[] = [];
let lastUsed = 0;
let frame = 0;
let svg: SVGSVGElement | null = null;
let layers: SVGGElement[] = [];

export function attach(el: SVGSVGElement | null): void {
  svg = el;
  layers = el
    ? LAYERS.map(([name]) => {
        const g = document.createElementNS(NS, "g");
        g.setAttribute("class", name);
        return g;
      })
    : [];
  el?.replaceChildren(...layers);
}

const trail = (points: InkPoint[], continued: boolean): Trail => ({ points, done: false, continued, paths: [], drawn: false });

export function begin(p: Vec): void {
  trails.push(trail([[p.x, p.y, 0.5]], false));
  wake();
}

export function extend(p: Vec): void {
  const t = trails[trails.length - 1];
  if (!t || t.done) return;
  const last = t.points[t.points.length - 1];
  if (Math.hypot(p.x - last[0], p.y - last[1]) > 1) {
    t.points.push([p.x, p.y, 0.5]);
    t.drawn = false;
    if (t.points.length >= LONG) {
      t.done = true;
      trails.push(trail(t.points.slice(-OVERLAP), true));
    }
  }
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

function draw(t: Trail): void {
  if (t.drawn) return;
  t.drawn = true;
  if (!t.paths.length) t.paths = layers.map((g) => g.appendChild(document.createElementNS(NS, "path")));
  const byWidth = new Map<number, string>();
  LAYERS.forEach(([, width], i) => {
    if (!byWidth.has(width)) byWidth.set(width, laserPath(t.points, width, t.continued));
    t.paths[i]?.setAttribute("d", byWidth.get(width)!);
  });
}

function tick(now: number): void {
  frame = 0;
  // Several strokes in a row stay together until you pause, then fade as one.
  const busy = trails.some((t) => !t.done);
  const idle = busy ? 0 : now - lastUsed;
  if (idle > LINGER + FADE) {
    trails = [];
    layers.forEach((g) => g.replaceChildren());
  }
  if (svg) {
    svg.style.opacity = String(1 - Math.max(0, idle - LINGER) / FADE);
    trails.forEach(draw);
  }
  if (trails.length && !busy) frame = requestAnimationFrame(tick);
}
