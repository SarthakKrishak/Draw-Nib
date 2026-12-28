import "@fontsource-variable/bricolage-grotesque/opsz.css";
import "@fontsource/shantell-sans/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./site.css";
import { keyboard, liveArrow, modes, swatches } from "./demos";
import { startThread } from "./thread";

document.documentElement.classList.add("js");

swatches();
liveArrow();
keyboard();
modes();

// Ink in the scenes is drawn when you get to it.
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add("seen");
    seen.unobserve(e.target);
  }
}, { threshold: 0.45 });
document.querySelectorAll(".win-frame, .hint, .layers, .penbtn").forEach((el) => seen.observe(el));

// The line follows the layout, and the layout depends on the fonts.
void Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]).then(startThread);

// ── Download ─────────────────────────────────────────────────────────────────

const agent = navigator.userAgent;
const windows = /Windows/.test(agent);
if (!windows) {
  const what = /iPhone|iPad|Android/.test(agent) ? "Nib runs on Windows, so open this page on your PC." : "Nib only runs on Windows 10 and 11.";
  document.querySelectorAll("[data-platform]").forEach((el) => (el.textContent = what));
}
const thanks = document.querySelector<HTMLDialogElement>(".thanks")!;
document.querySelectorAll<HTMLElement>("[data-download]").forEach((a) => {
  const label = a.querySelector(".label")!;
  const usual = label.textContent;
  a.addEventListener("click", () => {
    if (a.classList.contains("going")) return;
    a.classList.add("going");
    label.textContent = a.dataset.going!;
    // Long enough to see the nib press down, then what to do with the file.
    setTimeout(() => thanks.showModal(), 650);
    setTimeout(() => { a.classList.remove("going"); label.textContent = usual; }, 5000);
  });
});
thanks.addEventListener("click", (e) => e.target === thanks && thanks.close());

// ── The real pen ─────────────────────────────────────────────────────────────
// Nib itself is a good deal heavier than this page, so it arrives afterwards.

const overlay = () => import("./overlay");
const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 600));
addEventListener("load", () => idle(() => void overlay()));
document.querySelector("[data-pen]")!.addEventListener("click", () => void overlay().then((o) => o.pickUpPen()));
