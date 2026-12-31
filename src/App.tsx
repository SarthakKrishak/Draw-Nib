import { useEffect, useLayoutEffect, useRef } from "react";
import { Tooltip } from "radix-ui";
import { Canvas } from "./canvas/Canvas";
import { Halo } from "./canvas/Halo";
import { handleKey, installClipboard, runNamed } from "./actions";
import * as native from "./native";
import { setPrefs, toast, useNib } from "./state/store";
import { greetNewVersion, watchForUpdates } from "./updates";
import { homeMonitor, homeWork, uiScale } from "./ui/layout";
import { CanvasMenu } from "./ui/Menus";
import { ShortcutsDialog, registerHotkeys } from "./ui/Shortcuts";
import { StylePanel } from "./ui/StylePanel";
import { Toasts } from "./ui/Toasts";
import { Toolbar } from "./ui/Toolbar";

export function App() {
  useTheme();
  useCapture();
  useStartup();
  const started = useNib((s) => s.monitors.length > 0);
  const halo = useNib((s) => s.prefs.halo && !s.capturing);
  return (
    <Tooltip.Provider delayDuration={500} skipDelayDuration={200}>
      <CanvasMenu><div className="nib-root"><Canvas /></div></CanvasMenu>
      {halo && <Halo />}
      {started && <Interface />}
      <ShortcutsDialog />
    </Tooltip.Provider>
  );
}

/** Toolbar and panels, placed inside the work area of the toolbar's monitor. */
function Interface() {
  const monitors = useNib((s) => s.monitors);
  const prefs = useNib((s) => s.prefs);
  const ghost = useNib((s) => s.ghost);
  const capturing = useNib((s) => s.capturing);
  const snipping = useNib((s) => s.tool === "snip");
  const drawing = useNib((s) => s.drawing);

  const where = { monitors, prefs };
  const scale = uiScale(homeMonitor(where));
  const work = homeWork(where);
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    style.fontSize = `${16 * scale}px`;
    // Dialogs live outside this element but belong on the same monitor.
    style.setProperty("--home-x", `${work.x + work.w / 2}px`);
    style.setProperty("--home-y", `${work.y + work.h / 2}px`);
    style.setProperty("--home-w", `${work.w}px`);
    style.setProperty("--home-h", `${work.h}px`);
  }, [scale, work.x, work.y, work.w, work.h]);

  return (
    <div className="nib-ui" data-edge={prefs.dock.edge} data-hidden={capturing || snipping || undefined} style={{ left: work.x, top: work.y, width: work.w, height: work.h }}>
      {!ghost && <Toolbar />}
      {!ghost && drawing && prefs.showStyles && <StylePanel />}
      <Toasts />
    </div>
  );
}

function useTheme() {
  const theme = useNib((s) => s.prefs.theme);
  useLayoutEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = theme === "system" ? (dark.matches ? "dark" : "light") : theme;
    };
    apply();
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [theme]);
}

/** Decide who gets the mouse: Nib, or the apps underneath. */
function useCapture() {
  const capture = useNib((s) => s.drawing || s.open > 0 || s.dialog !== null);
  const was = useRef(false);
  useEffect(() => {
    if (capture === was.current) return;
    was.current = capture;
    void native.setCapture(capture, true);
    if (!capture) void native.releaseFocus();
  }, [capture]);
}

function useStartup() {
  useEffect(() => {
    const place = (l: native.Layout) => useNib.setState({ monitors: l.monitors });
    const stops = [
      native.on("layout", place),
      native.on("action", runNamed),
      native.on("captured", () => useNib.setState({ capturing: false })),
      installClipboard(),
      watchForUpdates(),
    ];
    const onKey = (e: KeyboardEvent) => {
      // A menu that just closed on Escape has already used this key press.
      if (!e.defaultPrevented && handleKey(e)) e.preventDefault();
    };
    const block = (e: Event) => e.preventDefault();
    // The scaling can change a moment after the monitors did. Everything is
    // placed by both, so place it again.
    const refit = () => useNib.setState((s) => ({ monitors: [...s.monitors] }));
    window.addEventListener("keydown", onKey);
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    // The browser's own menu offers to reload the page, which would take all the
    // ink with it.
    window.addEventListener("contextmenu", block);
    if (native.native) window.addEventListener("resize", refit);

    void native.ready().then(async (layout) => {
      place(layout);
      const refused = await registerHotkeys();
      const { prefs } = useNib.getState();
      const keys = prefs.hotkeys["toggle-draw"];
      if (refused.includes("toggle-draw")) {
        toast({ title: `${keys} is taken`, body: "Another app uses it. Pick a different shortcut in Menu › Keyboard shortcuts." }, 12);
      } else if (!prefs.welcomed) {
        toast({ title: "Nib is ready", body: `Pick a tool, or press ${keys}, and draw anywhere on your screen. Esc goes back to your apps.` }, 12);
        setPrefs({ welcomed: true, version: await native.version() });
      }
      await greetNewVersion();
    });

    return () => {
      stops.forEach((stop) => stop());
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
      window.removeEventListener("contextmenu", block);
      window.removeEventListener("resize", refit);
    };
  }, []);
}
