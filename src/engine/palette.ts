import type { Color, Font, NamedColor, Size } from "./types";

export const STROKE: Record<Size, number> = { s: 2.5, m: 4, l: 6.5, xl: 11 };
export const MARKER: Record<Size, number> = { s: 14, m: 22, l: 32, xl: 46 };
export const TEXT_SIZE: Record<Size, number> = { s: 18, m: 26, l: 38, xl: 52 };
export const LABEL_SIZE: Record<Size, number> = { s: 18, m: 22, l: 28, xl: 36 };

export const LINE_HEIGHT = 1.35;

export const FONT_FAMILY: Record<Font, string> = {
  draw: '"Shantell Sans", "Segoe Print", cursive',
  sans: '"IBM Plex Sans", "Segoe UI", sans-serif',
  serif: '"IBM Plex Serif", Georgia, serif',
  mono: '"IBM Plex Mono", Consolas, monospace',
};

const INK: Record<NamedColor, string> = {
  black: "#1d1d1d",
  grey: "#9fa8b2",
  "light-violet": "#e085f4",
  violet: "#ae3ec9",
  blue: "#4465e9",
  "light-blue": "#4ba1f1",
  yellow: "#f1ac4b",
  orange: "#e16919",
  green: "#099268",
  "light-green": "#4cb05e",
  "light-red": "#f87777",
  red: "#e03131",
  white: "#ffffff",
  pink: "#e8488a",
  teal: "#12a5b5",
};

const MARKER_INK: Partial<Record<NamedColor, string>> = {
  black: "#fddd00",
  yellow: "#fddd00",
  "light-green": "#00ff00",
  "light-blue": "#00d2ff",
  pink: "#ff3c9d",
  orange: "#ff9500",
};

const NOTE: Partial<Record<NamedColor, string>> = {
  black: "#fce19c",
  yellow: "#fed49a",
  white: "#ffffff",
};

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mix(a: string, b: string, amount: number): string {
  const x = channels(a);
  const y = channels(b);
  return `#${x
    .map((c, i) => Math.round(c + (y[i] - c) * amount).toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * Stroke and text colour. On a blackboard the black pen turns into chalk,
 * because black on black would be invisible.
 */
export function ink(color: Color, onBlack = false): string {
  if (onBlack && color === "black") return "#f2f2f2";
  return color.startsWith("#") ? color : INK[color as NamedColor];
}

/** The pale opaque colour behind a "solid" or "pattern" fill. */
export function tint(color: Color, onBlack = false): string {
  const c = ink(color, onBlack);
  return onBlack ? mix(c, "#1b1b1f", 0.74) : mix(c, "#ffffff", color === "white" ? 0 : 0.8);
}

export function marker(color: Color): string {
  return MARKER_INK[color as NamedColor] ?? ink(color);
}

export function noteColor(color: Color): string {
  return NOTE[color as NamedColor] ?? mix(ink(color), "#ffffff", 0.42);
}

export const isHex = (v: unknown): v is `#${string}` =>
  typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
