// Text measurement. The browser lays the text out once in a hidden element
// that uses the same CSS as the canvas, so the numbers match what is drawn.
import type { Font } from "./types";
import { FONT_FAMILY, LINE_HEIGHT } from "./palette";

const cache = new Map<string, { w: number; h: number }>();
let probe: HTMLDivElement | null = null;

export function measureText(text: string, font: Font, size: number, maxWidth: number | null): { w: number; h: number } {
  const key = `${font}|${size}|${maxWidth}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  if (typeof document === "undefined") {
    // Unit tests run without a page; a rough estimate is enough there.
    const lines = text.split("\n");
    return { w: Math.max(...lines.map((l) => l.length)) * size * 0.6, h: lines.length * size * LINE_HEIGHT };
  }
  if (!probe) {
    probe = document.createElement("div");
    probe.className = "nib-text";
    probe.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;pointer-events:none";
    document.body.appendChild(probe);
  }
  probe.style.fontFamily = FONT_FAMILY[font];
  probe.style.fontSize = `${size}px`;
  probe.style.width = maxWidth === null ? "max-content" : `${maxWidth}px`;
  // A trailing newline only gets a line of its own if something follows it.
  probe.textContent = text === "" || text.endsWith("\n") ? `${text}\u200b` : text;
  const box = probe.getBoundingClientRect();
  const result = { w: Math.ceil(box.width), h: Math.ceil(box.height) };
  if (cache.size > 2000) cache.clear();
  cache.set(key, result);
  return result;
}

/** Load the drawing fonts up front; text measured before that is wrong. */
export async function loadFonts(): Promise<void> {
  await Promise.all(
    Object.values(FONT_FAMILY).map((family) => document.fonts.load(`500 24px ${family}`, "abc").catch(() => null)),
  );
  cache.clear();
}
