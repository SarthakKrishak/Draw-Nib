// The line. One stroke of ink that starts as the logo's squiggle under the
// headline and is written down the page by the pen as you scroll.

interface P { x: number; y: number }
interface Sample extends P { l: number }

const STEP = 6;
const CHUNK = 96;
const NS = "http://www.w3.org/2000/svg";

/** The ink of the logo, from where the nib touches down to the last flick. */
const INK = ["#0170fd", "#4a45fc", "#8f38fa", "#da2cde", "#fb3ab5", "#fb364f", "#fb7922", "#fcbb04"];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function inkAt(t: number): string {
  const k = Math.max(0, Math.min(0.9999, t)) * (INK.length - 1);
  const a = rgb(INK[Math.floor(k)]);
  const b = rgb(INK[Math.floor(k) + 1]);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * (k % 1))).join(" ")})`;
}

/** The logo's squiggle, in the unit square. */
const SQUIGGLE: [number, number][] = [
  [0.02, 0.36], [0.0, 0.62], [0.07, 0.8], [0.2, 0.72], [0.36, 0.42], [0.52, 0.1], [0.63, 0.12],
  [0.61, 0.36], [0.5, 0.66], [0.5, 0.92], [0.6, 0.95], [0.74, 0.62], [0.88, 0.36], [0.985, 0.36], [0.97, 0.6], [0.915, 0.78],
];

export function squiggle(box: { x: number; y: number; w: number; h: number }): P[] {
  return SQUIGGLE.map(([x, y]) => ({ x: box.x + x * box.w, y: box.y + y * box.h }));
}

/** A turn round a point, from one angle to another, in degrees. No hand closes a circle, so it drifts. */
function loop(c: P, rx: number, ry: number, from: number, to: number, drift: number): P[] {
  const n = Math.ceil(Math.abs(to - from) / 36);
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return { x: c.x + rx * Math.cos(a) + drift * (i / n - 0.5), y: c.y + ry * Math.sin(a) };
  });
}

/** Centripetal Catmull-Rom: passes through every point without overshooting. */
export function spline(pts: P[]): P[] {
  const out: P[] = [];
  const gap = (a: P, b: P) => Math.max(1e-3, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i], p2 = pts[i + 1];
    const p0 = pts[i - 1] ?? { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
    const p3 = pts[i + 2] ?? { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y };
    const t1 = gap(p0, p1), t2 = t1 + gap(p1, p2), t3 = t2 + gap(p2, p3);
    const n = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 3));
    for (let j = 0; j < n; j++) {
      const t = t1 + ((t2 - t1) * j) / n;
      const mix = (a: P, b: P, ta: number, tb: number): P => {
        const k = (t - ta) / (tb - ta);
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
      };
      const a1 = mix(p0, p1, 0, t1), a2 = mix(p1, p2, t1, t2), a3 = mix(p2, p3, t2, t3);
      const b1 = mix(a1, a2, 0, t2), b2 = mix(a2, a3, t1, t3);
      out.push(mix(b1, b2, t1, t2));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function even(raw: P[]): Sample[] {
  const out: Sample[] = [{ ...raw[0], l: 0 }];
  let carry = 0;
  let total = 0;
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1], b = raw[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    let at = STEP - carry;
    while (at <= d) {
      total += STEP;
      out.push({ x: a.x + ((b.x - a.x) * at) / d, y: a.y + ((b.y - a.y) * at) / d, l: total });
      at += STEP;
    }
    carry = d - (at - STEP);
  }
  return out;
}

const make = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

interface Chunk { path: SVGPathElement; from: number; to: number; state: number }

export function startThread(): void {
  const svg = document.querySelector<SVGSVGElement>(".thread")!;
  const pen = document.querySelector<SVGSVGElement>(".pen")!;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let samples: Sample[] = [];
  let lowest: number[] = [];
  let chunks: Chunk[] = [];
  let heroEnd = 0;
  let penSize = 200;
  let at = 0;
  let intro = still || scrollY > innerHeight * 0.5 ? 1 : 0;
  let running = false;
  let last = 0;
  let tilt = 0;
  let dark = [0, 0];

  const abs = (sel: string) => {
    const r = document.querySelector(sel)!.getBoundingClientRect();
    return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height };
  };
  const on = (sel: string, fx: number, fy: number): P => {
    const b = abs(sel);
    return { x: b.x + b.w * fx, y: b.y + b.h * fy };
  };

  function route(): { points: P[]; hero: number } {
    const W = document.documentElement.clientWidth;
    const narrow = W < 900;
    const stage = abs(".stage");
    const start = squiggle(narrow
      ? { x: stage.x + 4, y: stage.y + stage.h * 0.3, w: stage.w * 0.78, h: stage.h * 0.56 }
      : { x: stage.x + stage.w * 0.04, y: stage.y + stage.h * 0.4, w: Math.min(stage.w * 0.76, (W - 20 - penSize - stage.x - stage.w * 0.04) / 0.915), h: stage.h * 0.62 });
    const mark = abs(".mark-it");
    const end = squiggle({ x: mark.x + mark.w * 0.01, y: mark.y + mark.h * 0.88, w: mark.w * 0.99, h: mark.w * 0.2 });
    const text = abs("#uses .head");
    // Two lanes in the margins, and crossings only where nothing is written.
    const L = narrow ? 5 : Math.max(12, text.x - 84);
    const R = narrow ? W - 7 : Math.min(W - 18, W - text.x + 28);
    const side = (sel: string, x: number, fy: number): P => ({ x, y: on(sel, 0, fy).y });
    const scene = (n: number) => `.scene:nth-of-type(${n})`;

    const middle: P[] = narrow
      ? [
          side(".hero-copy", R, 0.1), side("#uses", R + 2, 0.02), side(scene(1), R - 1, 0.5), side(scene(2), R + 2, 0.5), side(scene(3), R - 1, 0.5),
          side(scene(4), R + 2, 0.5), side("#pad", R, 0.5), side("#modes", R + 2, 0.5), side("#screens", R, 0.02), on(".laptop", 1.5, -0.66), on(".laptop", 0.5, -0.56), on(".laptop", -0.03, -0.16),
        ]
      : [
          { x: R - 30, y: on(".stage", 0, 1.12).y }, side("#uses", R + 8, 0.03), on("#uses .head", 1.42, 0.55), on("#uses .head", 1.3, 0.95), on("#uses .head", 1.14, 0.66), on("#uses .head", 1.34, 0.5),
          side(scene(1), R, 0.18), side(scene(1), R + 6, 0.8), on(scene(1), 0.86, 1.16), on(scene(2), 0.5, 0.12), on(scene(2), 0.16, 0.05), side(scene(2), L, 0.45),
          side(scene(2), L + 6, 0.9), on(scene(2), 0.15, 1.17), on(scene(3), 0.5, 0.12), on(scene(3), 0.84, 0.05), side(scene(3), R, 0.45),
          side(scene(3), R - 4, 0.9), on(scene(3), 0.85, 1.17), on(scene(4), 0.5, 0.12), on(scene(4), 0.16, 0.05), side(scene(4), L, 0.5), side("#pad", L - 4, 0.1), side("#pad", L + 4, 0.75),
          side("#modes", L + 30, -0.03), on("#modes", 0.3, 0.02), on("#modes", 0.75, -0.01), side("#modes", R, 0.14), side("#modes", R + 6, 0.7),
          side("#screens", R - 40, -0.03), on("#screens", 0.7, 0.01), on("#screens", 0.25, 0), side("#screens", L, 0.09), side("#screens", L - 6, 0.34),
        ];
    const lw = abs(".laptop").w;
    const screens: P[] = [
      on(".laptop", 0.1, 0.24), on(".laptop", 0.22, 0.66), ...loop(on(".laptop", 0.5, 0.46), lw * 0.1, lw * 0.13, -150, 262, lw * 0.13), on(".laptop", 0.98, 0.42),
      on(".tall", 0.12, 0.66), on(".tall", 0.36, 0.44), ...loop(on(".tall", 0.64, 0.48), lw * 0.13, lw * 0.16, -130, 262, lw * 0.17), on(".tall", 0.88, 0.34),
    ];
    const tail: P[] = narrow
      ? [
          side("#edit", R, 0.02), side("#edit", R + 2, 0.6), side("#keys", R, 0.2), side("#keys", R + 2, 0.8), side("#spec", R, 0.3), side("#install", R + 2, 0.1), side("#install", R, 0.8),
          side("#last", R, 0.03), side("#last", W * 0.5, 0.06), side("#last", L + 4, 0.12), side("#last", L, 0.24),
        ]
      : [
          { x: R, y: on(".tall", 0, 0.7).y }, side("#edit", R + 6, 0.2), side("#edit", R - 4, 0.8), on("#keys", 0.75, 0), on("#keys", 0.25, 0.015), side("#keys", L, 0.12), side("#keys", L - 6, 0.7),
          side("#spec", L + 4, 0.12), side("#spec", L, 0.86), on("#install", 0.3, 0), on("#install", 0.7, 0.02), side("#install", R, 0.14), side("#install", R + 4, 0.36),
          ...loop(on("#install", 0.87, 0.68), 78, 92, 0, 436, -120),
          on("#install", 0.6, 0.985), on("#install", 0.2, 1.01), side("#last", L, 0.16), side("#last", L + 6, 0.32),
        ];
    return { points: [...start, ...middle, ...screens, ...tail, ...end], hero: start.length };
  }

  function build(): void {
    const W = document.documentElement.clientWidth;
    penSize = W < 900 ? W * 0.3 : Math.min(300, W * 0.19, abs(".stage").h * 0.82);
    const { points, hero } = route();
    const height = document.documentElement.scrollHeight;
    svg.setAttribute("width", String(document.documentElement.clientWidth));
    svg.setAttribute("height", String(height));
    samples = even(spline(points));
    // The specification is printed on black, where a black pen needs more light.
    const s = abs("#spec");
    dark = [s.y, s.y + s.h];
    const first = points[hero - 1];
    let best = Infinity;
    // Where the squiggle under the headline stops. Only look near the start.
    for (const s of samples.slice(0, 900)) {
      const d = Math.hypot(s.x - first.x, s.y - first.y);
      if (d < best) { best = d; heroEnd = s.l; }
    }
    lowest = [];
    samples.reduce((m, s, i) => (lowest[i] = Math.max(m, s.y)), 0);

    const thick = Math.max(9, Math.min(24, W * 0.0145));
    const thin = Math.max(5, Math.min(11, W * 0.0072));
    const total = samples[samples.length - 1].l;
    const endInk = total - 1.55 * abs(".mark-it").w;
    const colour = (l: number) => {
      if (l <= heroEnd) return inkAt(l / heroEnd);
      if (l >= endInk) return inkAt((l - endInk) / (total - endInk));
      return inkAt(1 - (l - heroEnd) / (endInk - heroEnd));
    };
    const width = (l: number) => {
      const a = Math.max(0, 1 - Math.max(0, l - heroEnd) / 700);
      const b = Math.max(0, 1 - Math.max(0, endInk - l) / 700);
      return thin + (thick - thin) * Math.max(a, b);
    };

    svg.replaceChildren();
    const defs = make("defs", {});
    svg.append(defs);
    chunks = [];
    const per = CHUNK / STEP;
    for (let i = 0; i < samples.length - 1; i += per) {
      const part = samples.slice(i, i + per + 1);
      const a = part[0], b = part[part.length - 1];
      const id = `t${i}`;
      const g = make("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      g.append(make("stop", { offset: 0, "stop-color": colour(a.l) }), make("stop", { offset: 1, "stop-color": colour(b.l) }));
      defs.append(g);
      const path = make("path", {
        d: "M" + part.map((s) => `${s.x.toFixed(1)} ${s.y.toFixed(1)}`).join("L"),
        stroke: `url(#${id})`, "stroke-width": width(a.l).toFixed(2), visibility: "hidden",
      });
      svg.append(path);
      chunks.push({ path, from: a.l, to: b.l, state: 0 });
    }
    paint();
  }

  /** How far the pen should have got for the current scroll position. */
  function target(): number {
    const total = samples[samples.length - 1].l;
    if (still) return total;
    const room = document.documentElement.scrollHeight - innerHeight;
    if (scrollY >= room - 4) return total;
    const y = scrollY + innerHeight * 0.6;
    let lo = 0, hi = lowest.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lowest[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    // Before any scrolling, only the squiggle is there.
    const eager = Math.min(1, scrollY / 160);
    return Math.max(heroEnd, heroEnd + (samples[lo].l - heroEnd) * eager);
  }

  function paint(): void {
    for (const c of chunks) {
      const state = at >= c.to ? 2 : at > c.from ? 1 : 0;
      if (state === 1) {
        c.path.setAttribute("stroke-dasharray", `${at - c.from} 9999`);
        if (c.state !== 1) c.path.setAttribute("visibility", "visible");
      } else if (state !== c.state) {
        c.path.setAttribute("visibility", state ? "visible" : "hidden");
        c.path.removeAttribute("stroke-dasharray");
      }
      c.state = state;
    }
    const i = Math.min(samples.length - 1, Math.round(at / STEP));
    const s = samples[i], ahead = samples[Math.min(samples.length - 1, i + 4)];
    tilt += (Math.max(-1, Math.min(1, (ahead.x - s.x) / (4 * STEP))) * 7 - tilt) * 0.12;
    const total = samples[samples.length - 1].l;
    const big = Math.max(1 - Math.max(0, at - heroEnd) / 900, 1 - (total - at) / 900, 0);
    const k = 0.42 + 0.58 * Math.min(1, big);
    pen.style.width = `${penSize}px`;
    pen.classList.toggle("lit", s.y > dark[0] + 30 && s.y < dark[1] + 30);
    // The tip of the nib sits at (1.6%, 98%) of its drawing.
    pen.style.transform = `translate(${s.x}px, ${s.y}px) scale(${k.toFixed(3)}) rotate(${tilt.toFixed(2)}deg) translate(-1.6%, -98%)`;
  }

  function frame(now: number): void {
    // A frame can carry a timestamp from just before it was asked for.
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    if (intro < 1) {
      intro = Math.min(1, intro + dt / 1.9);
      const e = intro < 0.5 ? 2 * intro * intro : 1 - (-2 * intro + 2) ** 2 / 2;
      at = heroEnd * e;
    } else {
      const to = target();
      const gap = to - at;
      at = Math.abs(gap) < 0.6 ? to : at + gap * (1 - Math.exp(-dt * 6.5));
      if (at === to) {
        paint();
        running = false;
        return;
      }
    }
    paint();
    requestAnimationFrame(frame);
  }
  const wake = () => {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  };

  build();
  if (still || intro === 1) at = target();
  document.documentElement.classList.add("inked");
  paint();
  wake();
  addEventListener("scroll", wake, { passive: true });

  let timer = 0;
  let known = `${document.documentElement.clientWidth}x${document.documentElement.scrollHeight}`;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const size = `${document.documentElement.clientWidth}x${document.documentElement.scrollHeight}`;
      if (size === known) return;
      known = size;
      const part = at / samples[samples.length - 1].l;
      build();
      at = still ? target() : Math.max(heroEnd, part * samples[samples.length - 1].l);
      paint();
      wake();
    }, 120);
  }).observe(document.body);
}
