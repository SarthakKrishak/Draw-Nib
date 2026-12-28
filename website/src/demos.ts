// The smaller live pieces. Everything drawn here comes from the app's engine.
import { arrowBody, arrowHead, cleanPath, dashedLines, geoOutline, inkPath, sketchPath } from "../../src/engine/paths";
import { ink, marker, MARKER, STROKE } from "../../src/engine/palette";
import { COLORS, GEOS, type Dash, type Geo, type InkPoint, type Size } from "../../src/engine/types";
import { HOTKEYS } from "../../src/state/hotkeys";

const wave = (w: number, amp: number, turns: number): InkPoint[] =>
  Array.from({ length: 48 }, (_, i) => {
    const t = i / 47;
    return [t * w, Math.sin(t * Math.PI * 2 * turns) * amp * (1 - t * 0.35), 0.5];
  });

const g = (x: number, y: number, inner: string) => `<g transform="translate(${x} ${y})">${inner}</g>`;
const label = (x: number, y: number, text: string) => `<text x="${x}" y="${y}">${text}</text>`;

/** The printed part of the test pad: what someone before you already tried. */
export function swatches(): void {
  const host = document.querySelector(".swatches")!;
  const sizes: Size[] = ["s", "m", "l", "xl"];
  const widths = sizes.map((s, i) => g(16, 34 + i * 44, `<path d="${inkPath(wave(150, 9, 2.5), STROKE[s], false, true)}" fill="#1d1d1d"/>`) + label(196, 40 + i * 44, s.toUpperCase())).join("");

  const colours = COLORS.filter((c) => c !== "white").map((c, i) => `<circle cx="${22 + (i % 7) * 32}" cy="${20 + Math.floor(i / 7) * 32}" r="11" fill="${ink(c)}"/>`).join("");

  const dashes: Dash[] = ["draw", "dashed", "dotted", "solid"];
  const boxes = dashes.map((d, i) => {
    const o = geoOutline("rectangle", 44, 44);
    const w = STROKE.m;
    const c = ink((["violet", "teal", "orange", "blue"] as const)[i]);
    const body = d === "draw" ? `<path d="${sketchPath(o, w, 11)}" stroke="${c}" stroke-width="${w * 0.9}"/>`
      : d === "solid" ? `<path d="${cleanPath(o)}" stroke="${c}" stroke-width="${w}"/>`
        : dashedLines(o, w, d).map((l) => `<path d="${l.d}" stroke="${c}" stroke-width="${w}" stroke-dasharray="${l.array ?? ""}" stroke-dashoffset="${l.offset ?? 0}"/>`).join("");
    return g(12 + i * 58, 10, body);
  }).join("");

  const shapes = (GEOS as readonly Geo[]).slice(0, 16).map((k, i) =>
    g(10 + (i % 8) * 33, 8 + Math.floor(i / 8) * 38, `<path d="${sketchPath(geoOutline(k, 22, 22), 2, i + 3)}" stroke="#1d1d1d" stroke-width="2"/>`)).join("");

  const marks = (["yellow", "light-green", "light-blue", "pink"] as const).map((c, i) =>
    `<path d="M${18 + i * 2} ${22 + i * 30}c60 ${i % 2 ? 4 : -4} 120 ${i % 2 ? -4 : 4} ${176 - i * 14} 0" stroke="${marker(c)}" stroke-width="${MARKER.m}" stroke-opacity=".5"/>`).join("");

  const cell = (name: string, w: number, h: number, inner: string) => `<figure><svg viewBox="0 0 ${w} ${h}" fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</svg><figcaption>${name}</figcaption></figure>`;
  host.innerHTML = cell("four widths", 222, 190, widths) + cell("ink", 240, 74, colours) + cell("highlighter", 210, 130, marks) + cell("lines", 240, 66, boxes) + cell("shapes", 274, 80, shapes);
}

/** The arrow you can bend. */
export function liveArrow(): void {
  const svg = document.querySelector<SVGSVGElement>(".live")!;
  const bend = document.querySelector<HTMLInputElement>("#bend")!;
  const state = { bend: 70, color: "#fb364f", size: "xl" as Size };
  const from = { x: 90, y: 270 };
  const to = { x: 380, y: -160 };

  const draw = () => {
    const body = arrowBody(to, state.bend);
    const w = STROKE[state.size] * 1.5;
    const head = arrowHead("arrow", body, true, w)!;
    const m = body.middle;
    svg.innerHTML = `<g transform="translate(${from.x} ${from.y})" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="${body.d}" stroke="${state.color}" stroke-width="${w}"/><path d="${head.d}" stroke="${state.color}" stroke-width="${w}"/>
      <path d="${body.d}" stroke="#2f80ed" stroke-width="1.5"/>
      <g fill="#fff" stroke="#2f80ed" stroke-width="2"><circle r="7"/><circle cx="${to.x}" cy="${to.y}" r="7"/><circle class="grab" cx="${m.x}" cy="${m.y}" r="8"/></g></g>`;
  };
  bend.addEventListener("input", () => { state.bend = +bend.value; draw(); });

  // The middle handle can be dragged too, as in the app.
  let held = false;
  svg.addEventListener("pointerdown", (e) => {
    if (!(e.target as Element).classList.contains("grab")) return;
    held = true;
    svg.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  svg.addEventListener("pointermove", (e) => {
    if (!held) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
    const len = Math.hypot(to.x, to.y);
    const mid = { x: from.x + to.x / 2, y: from.y + to.y / 2 };
    state.bend = Math.max(-150, Math.min(150, ((p.x - mid.x) * -to.y + (p.y - mid.y) * to.x) / len));
    bend.value = String(state.bend);
    draw();
  });
  const drop = () => (held = false);
  svg.addEventListener("pointerup", drop);
  svg.addEventListener("pointercancel", drop);

  const choices = <T extends string>(sel: string, items: [T, string, string][], current: T, pick: (v: T) => void) => {
    const host = document.querySelector(sel)!;
    host.innerHTML = items.map(([v, name, inner]) => `<button type="button" data-v="${v}" aria-label="${name}" aria-pressed="${v === current}">${inner}</button>`).join("");
    host.addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>("button");
      if (!b) return;
      host.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      pick(b.dataset.v as T);
      draw();
    });
  };
  choices(".inks", [["#0170fd", "Blue"], ["#8f38fa", "Violet"], ["#fb3ab5", "Pink"], ["#fb364f", "Red"], ["#fb7922", "Orange"], ["#1d1d1d", "Black"]].map(([c, n]) => [c, n, `<i style="background:${c}"></i>`]), state.color, (c) => (state.color = c));
  choices<Size>(".sizes", (["s", "m", "l", "xl"] as Size[]).map((s) => [s, `Width ${s.toUpperCase()}`, s.toUpperCase()]), state.size, (s) => (state.size = s));
  draw();
}

const ROWS: [string, number][][] = [
  [["Esc", 1], ["1", 1], ["2", 1], ["3", 1], ["4", 1], ["5", 1], ["6", 1], ["7", 1], ["8", 1], ["9", 1], ["0", 1], ["Back", 1.6]],
  [["Tab", 1.5], ["Q", 1], ["W", 1], ["E", 1], ["R", 1], ["T", 1], ["Y", 1], ["U", 1], ["I", 1], ["O", 1], ["P", 1], ["[", 1.1]],
  [["Caps", 1.8], ["A", 1], ["S", 1], ["D", 1], ["F", 1], ["G", 1], ["H", 1], ["J", 1], ["K", 1], ["L", 1], ["Enter", 1.8]],
  [["Shift", 2.3], ["Z", 1], ["X", 1], ["C", 1], ["V", 1], ["B", 1], ["N", 1], ["M", 1], [",", 1], [".", 1], ["/", 1.3]],
  [["Ctrl", 1.5], ["Win", 1.2], ["Alt", 1.3], ["Space", 5.6], ["Alt ", 1.2], ["Ctrl ", 1.8]],
];

/** The keyboard. Pointing at a shortcut presses its keys. */
export function keyboard(): void {
  const board = document.querySelector(".board")!;
  const list = document.querySelector(".combos")!;
  board.innerHTML = ROWS.map((r) => `<div>${r.map(([k, w]) => `<kbd data-k="${k}" style="--w:${w}">${k.trim() === "Space" ? "" : k.trim()}</kbd>`).join("")}</div>`).join("");
  list.innerHTML = Object.values(HOTKEYS).map((h) => `<li><button type="button" data-keys="${h.keys}"><span>${h.label}</span><span class="fine">${h.keys.split("+").join(" ")}</span></button></li>`).join("");

  const show = (b: Element) => {
    list.querySelectorAll("button").forEach((x) => x.toggleAttribute("data-on", x === b));
    const keys = (b as HTMLElement).dataset.keys!.split("+");
    board.querySelectorAll<HTMLElement>("kbd").forEach((k) => k.toggleAttribute("data-on", keys.includes(k.dataset.k!)));
  };
  const buttons = [...list.querySelectorAll("button")];
  for (const b of buttons) for (const type of ["pointerenter", "focus", "click"]) b.addEventListener(type, () => show(b));
  show(buttons[1]);

  addEventListener("nib-hotkey", (e) => {
    const b = buttons.find((x) => x.dataset.keys === (e as CustomEvent<string>).detail);
    if (b) show(b);
  });
}

export function modes(): void {
  const section = document.querySelector<HTMLElement>("#modes")!;
  const buttons = [...section.querySelectorAll<HTMLButtonElement>("[data-set]")];
  for (const b of buttons) {
    b.addEventListener("click", () => {
      section.dataset.mode = b.dataset.set;
      buttons.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    });
  }
}
