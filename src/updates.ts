// Tells people when there is a new version, and installs it when they say so.
import * as native from "./native";
import { changeToast, dismiss, setPrefs, toast, useNib } from "./state/store";

const HOUR = 60 * 60 * 1000;
const EVERY = 4 * HOUR;
const ASK_AGAIN = 24 * HOUR;

/** The message on screen, and the last time one was put off. */
let asking: { id: number; version: string } | null = null;
let putOff = { version: "", at: 0 };
let installing = false;

/** Not while drawing or with the toolbar hidden: someone may be presenting. */
const quiet = () => {
  const s = useNib.getState();
  return !s.drawing && !s.ghost && !s.capturing && s.open === 0 && s.dialog === null && s.monitors.length > 0;
};

function offer(asked = false): void {
  const { update } = useNib.getState();
  if (!update || installing || asking?.version === update.version) return;
  const { version, notes } = update;
  const text = {
    title: `Nib ${version} is here`,
    body: [notes, "Nib will close and reopen by itself. Ink on the screen is cleared."].filter(Boolean).join("\n"),
  };
  // The message can stay up for days, and be overtaken by an even newer version.
  if (asking) {
    asking.version = version;
    return changeToast(asking.id, text);
  }
  if (!asked && (!quiet() || (putOff.version === version && Date.now() - putOff.at < ASK_AGAIN))) return;
  const id = toast({
    ...text,
    action: { label: "Update now", run: () => void install() },
    later: "Later",
    onClose: () => {
      putOff = { version: asking?.version ?? version, at: Date.now() };
      asking = null;
    },
  }, Infinity);
  asking = { id, version };
}

async function install(): Promise<void> {
  if (installing) return;
  installing = true;
  const id = toast({ title: "Downloading the update", progress: 0 }, Infinity);
  let stop = () => {};
  try {
    // What was newest when the message appeared may have been replaced since.
    const update = await native.checkUpdate();
    useNib.setState({ update });
    if (!update) return void toast({ title: "You have the latest version" });
    changeToast(id, { title: `Downloading Nib ${update.version}` });
    stop = native.on("update-progress", (percent) =>
      changeToast(id, percent < 100 ? { progress: percent } : { title: `Installing Nib ${update.version}`, body: "Nib reopens in a moment.", progress: 100 }));
    await native.installUpdate();
  } catch (error) {
    console.error("[nib] update failed:", error);
    toast({
      title: "The update did not finish",
      body: "Nib has not been changed. Check your internet connection and try again.",
      action: { label: "Try again", run: () => void install() },
    }, 20);
  } finally {
    installing = false;
    stop();
    dismiss(id);
  }
}

/** Look for a new version. When `asked`, always say what came of it. */
export async function checkForUpdates(asked: boolean): Promise<void> {
  if (installing) return;
  try {
    const update = await native.checkUpdate();
    useNib.setState({ update });
    if (update) offer(asked);
    else if (asked) toast({ title: "You have the latest version", body: `This is Nib ${await native.version()}.` });
  } catch (error) {
    console.error("[nib] update check failed:", error);
    if (asked) toast({ title: "Could not check for updates", body: "Check your internet connection and try again." });
  }
}

export function watchForUpdates(): () => void {
  if (!native.native) return () => {};
  const check = () => void (useNib.getState().prefs.updates && checkForUpdates(false));
  // Not in the first moments after Windows starts, when the network may not be up.
  const first = setTimeout(check, 10_000);
  const timer = setInterval(check, EVERY);
  const stop = useNib.subscribe((s, before) => {
    if (s.drawing !== before.drawing || s.ghost !== before.ghost || s.open !== before.open || s.dialog !== before.dialog) offer();
  });
  return () => {
    clearTimeout(first);
    clearInterval(timer);
    stop();
  };
}

/** After an update, say so once. */
export async function greetNewVersion(): Promise<void> {
  if (!native.native) return;
  const version = await native.version();
  const { prefs } = useNib.getState();
  if (!version || prefs.version === version) return;
  if (prefs.welcomed) toast({ title: `Nib is now version ${version}`, body: "You are up to date." }, 8);
  setPrefs({ version });
}
