// The bridge to the Rust side. In a normal browser (`npm run dev`) every call
// falls back to something harmless, so the interface can be worked on there.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Box, Vec } from "./engine/types";

export const native = isTauri();

export interface Monitor {
  /** Physical pixels, relative to the overlay's top-left corner. */
  bounds: Box;
  work: Box;
  scale: number;
  primary: boolean;
}

export interface Layout {
  desktop: Box;
  monitors: Monitor[];
}

export interface Release {
  version: string;
  notes: string | null;
}

const call = <T>(command: string, args: Record<string, unknown>, fallback: T): Promise<T> =>
  native
    ? invoke<T>(command, args).catch((error) => {
        console.error(`[nib] ${command} failed:`, error);
        return fallback;
      })
    : Promise.resolve(fallback);

function browserLayout(): Layout {
  const dpr = window.devicePixelRatio;
  // A page is as wide as its window less the scrollbar, which nothing should sit under.
  const bounds = { x: 0, y: 0, w: Math.round(document.documentElement.clientWidth * dpr), h: Math.round(innerHeight * dpr) };
  return { desktop: bounds, monitors: [{ bounds, work: bounds, scale: dpr, primary: true }] };
}

export const toPhysical = (b: Box): Box => {
  const k = window.devicePixelRatio;
  // Going to CSS pixels and back can land a hair past a whole pixel, which
  // must not count as one more of them.
  const down = (n: number) => Math.floor(n * k + 0.01);
  const up = (n: number) => Math.ceil(n * k - 0.01);
  const [x, y] = [down(b.x), down(b.y)];
  return { x, y, w: up(b.x + b.w) - x, h: up(b.y + b.h) - y };
};

export const ready = () => call<Layout>("ready", {}, browserLayout());
export const setCapture = (on: boolean, focus: boolean) => call("set_capture", { on, focus }, undefined);
export const releaseFocus = () => call("release_focus", {}, undefined);
export const setHotAreas = (areas: Box[]) => call("set_hot_areas", { areas: areas.map(toPhysical) }, undefined);
export const setFollowCursor = (on: boolean) => call("set_follow_cursor", { on }, undefined);
export const setHotkeys = (keys: Record<string, string>) => call<string[]>("set_hotkeys", { keys }, []);
export const getAutostart = () => call("get_autostart", {}, false);
export const version = () => call("version", {}, "");
export const quit = () => call("quit", {}, undefined);
export const showInFolder = (path: string) => call("show_in_folder", { path }, undefined);

/** These report failure to the user, so they let the error through. */
export const checkUpdate = () => invoke<Release | null>("check_update");
export const installUpdate = () => invoke<void>("install_update");
export const setAutostart = (on: boolean) => invoke<boolean>("set_autostart", { on });
/** What became of a screenshot; `unsaved` says why there is no file, if there should be one. */
export interface Shot {
  copied: boolean;
  path: string | null;
  unsaved: string | null;
}
export const screenshot = (area: Box, save: boolean): Promise<Shot> =>
  native
    ? invoke("screenshot", { area: toPhysical(area), save })
    : Promise.reject(new Error("Screenshots only work in the installed app."));

interface Events {
  /** Another part of the system (tray, hotkey) wants an action to run. */
  action: string;
  layout: Layout;
  /** The mouse moved on or off Nib's interface while using other apps. */
  hover: boolean;
  /** Cursor position in physical pixels, relative to the overlay. */
  cursor: [number, number] | null;
  /** The screen has been photographed, so the interface may show itself again. */
  captured: null;
  /** How much of a new version has been downloaded, out of 100. */
  "update-progress": number;
}

export function on<K extends keyof Events>(event: K, handler: (payload: Events[K]) => void): () => void {
  if (!native) {
    if (event !== "layout") return () => {};
    const resized = () => handler(browserLayout() as Events[K]);
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }
  const stop = listen<Events[K]>(event, (e) => handler(e.payload));
  return () => void stop.then((f) => f());
}

export const cursorToCss = ([x, y]: [number, number]): Vec => ({
  x: x / window.devicePixelRatio,
  y: y / window.devicePixelRatio,
});
