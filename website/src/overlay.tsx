// Nib on the page: the same canvas, toolbar and panels as the desktop app,
// laid over the website instead of over Windows.
import { useEffect, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { Tooltip } from "radix-ui";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-serif/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "../../src/styles.css";
import "./overlay.css";
import { Check, Eraser, Highlighter, Pencil, Undo2 } from "lucide-react";
import { handleKey, installClipboard, pickTool, run, runNamed } from "../../src/actions";
import { Canvas } from "../../src/canvas/Canvas";
import { loadFonts } from "../../src/engine/measure";
import * as native from "../../src/native";
import { setDrawing, toast, useNib } from "../../src/state/store";
import { homeWork } from "../../src/ui/layout";
import { CanvasMenu } from "../../src/ui/Menus";
import { IconButton } from "../../src/ui/parts";
import { readCombo, ShortcutsDialog } from "../../src/ui/Shortcuts";
import { StylePanel } from "../../src/ui/StylePanel";
import { Toasts } from "../../src/ui/Toasts";
import { Toolbar } from "../../src/ui/Toolbar";

function Overlay() {
  const monitors = useNib((s) => s.monitors);
  const prefs = useNib((s) => s.prefs);
  const ghost = useNib((s) => s.ghost);
  const drawing = useNib((s) => s.drawing);
  const work = homeWork({ monitors, prefs });
  const small = work.w < 700;

  useStart();
  useLayoutEffect(() => {
    const { style, dataset } = document.documentElement;
    dataset.theme = prefs.theme === "dark" ? "dark" : "light";
    style.setProperty("--home-x", `${work.w / 2}px`);
    style.setProperty("--home-y", `${work.h / 2}px`);
    style.setProperty("--home-w", `${work.w}px`);
    style.setProperty("--home-h", `${work.h}px`);
  }, [prefs.theme, work.w, work.h]);

  return (
    <Tooltip.Provider delayDuration={500} skipDelayDuration={200}>
      <CanvasMenu><div className="nib-root"><Canvas /></div></CanvasMenu>
      {monitors.length > 0 && (
        <div className="nib-ui" data-edge={prefs.dock.edge} style={{ width: work.w, height: work.h }}>
          {!ghost && (small ? drawing && <Pocket /> : <Toolbar />)}
          {!ghost && !small && drawing && prefs.showStyles && <StylePanel />}
          <Toasts />
        </div>
      )}
      <ShortcutsDialog />
    </Tooltip.Provider>
  );
}

/** Phones have no room for the whole toolbar, and nowhere else to stop. */
function Pocket() {
  const tool = useNib((s) => s.tool);
  return (
    <div className="nib-panel nib-pocket">
      <IconButton label="Pen" active={tool === "draw"} onClick={() => pickTool("draw")}><Pencil strokeWidth={1.6} /></IconButton>
      <IconButton label="Highlighter" active={tool === "highlight"} onClick={() => pickTool("highlight")}><Highlighter strokeWidth={1.6} /></IconButton>
      <IconButton label="Eraser" active={tool === "eraser"} onClick={() => pickTool("eraser")}><Eraser strokeWidth={1.6} /></IconButton>
      <IconButton label="Undo" onClick={() => run("undo")}><Undo2 strokeWidth={1.6} /></IconButton>
      <button type="button" className="nib-done" onClick={() => setDrawing(false)}><Check strokeWidth={2} /> Done</button>
    </div>
  );
}

function useStart() {
  const drawing = useNib((s) => s.drawing);
  useEffect(() => {
    document.documentElement.classList.toggle("pen-down", drawing);
    // On a phone the bar with "Done" on it says enough.
    if (!drawing || told || innerWidth < 700) return;
    told = true;
    toast({ title: "You are drawing on the page", body: "Press Esc, or the mouse button on the toolbar, to click things again." }, 7);
  }, [drawing]);

  useEffect(() => {
    const place = (l: native.Layout) => useNib.setState({ monitors: l.monitors });
    const stops = [native.on("layout", place), installClipboard()];
    void native.ready().then(place);

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      const combo = readCombo(e);
      const hit = combo && Object.entries(useNib.getState().prefs.hotkeys).find(([, keys]) => keys === combo);
      if (hit && !useNib.getState().editing) {
        e.preventDefault();
        dispatchEvent(new CustomEvent("nib-hotkey", { detail: combo }));
        if (hit[0] === "snip") toast({ title: "Screenshots need the app", body: "A web page is not allowed to photograph your screen." });
        else runNamed(hit[0]);
        return;
      }
      if (handleKey(e)) e.preventDefault();
    };
    addEventListener("keydown", onKey);

    // Out in the open where there is something to try, out of the way elsewhere.
    const busy = new Set<Element>();
    const watch = new IntersectionObserver((entries) => {
      for (const e of entries) e.isIntersecting ? busy.add(e.target) : busy.delete(e.target);
      const collapse = busy.size === 0;
      useNib.setState((s) => (s.prefs.collapse === collapse ? s : { prefs: { ...s.prefs, collapse } }));
    }, { rootMargin: "-25% 0px -25% 0px" });
    document.querySelectorAll("#top, #pad").forEach((el) => watch.observe(el));

    return () => {
      stops.forEach((stop) => stop());
      removeEventListener("keydown", onKey);
      watch.disconnect();
    };
  }, []);
}

let told = false;

const host = document.createElement("div");
host.className = "nib-host";
document.body.append(host);
createRoot(host).render(<Overlay />);
void loadFonts();

export function pickUpPen(): void {
  pickTool("draw");
}
