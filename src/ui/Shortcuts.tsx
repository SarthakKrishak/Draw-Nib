import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import { TOOL_NAMES } from "../actions";
import { setHotkeys } from "../native";
import { HOTKEYS, setPrefs, useNib, type HotkeyAction } from "../state/store";
import { useOpen } from "./parts";

const GROUPS: [string, [string, string][]][] = [
  ["Tools", Object.values(TOOL_NAMES).flatMap((t) => (t.key ? [[t.label, t.key] as [string, string]] : []))],
  ["While drawing", [
    ["Back to your apps", "Esc"], ["Erase", "Right-drag"], ["Straight or square", "Shift"], ["From the centre", "Alt"], ["Copy while dragging", "Alt+Drag"],
    ["Thinner, thicker", "[ ]"], ["Hide drawings", "I"], ["Keep tool", "Q"], ["This list", "?"],
  ]],
  ["Edit", [
    ["Undo", "Ctrl+Z"], ["Redo", "Ctrl+Shift+Z"], ["Copy", "Ctrl+C"], ["Cut", "Ctrl+X"], ["Paste", "Ctrl+V"], ["Duplicate", "Ctrl+D"],
    ["Select all", "Ctrl+A"], ["Delete, or clear all", "Del"], ["Edit text", "Enter"], ["Bring to front", "]"], ["Send to back", "["], ["Move", "Arrows"],
  ]],
];

export function Keys({ keys }: { keys: string }) {
  return <>{keys.split("+").map((k) => <kbd key={k}>{k}</kbd>)}</>;
}

const NAMED: Record<string, string> = {
  " ": "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
};

/** Turn a key press into something like "Ctrl+Shift+D", or null if incomplete. */
export function readCombo(e: Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "shiftKey" | "altKey">): string | null {
  const code = e.code;
  const main = /^Key[A-Z]$/.test(code) ? code.slice(3)
    : /^Digit\d$/.test(code) ? code.slice(5)
      : /^F\d{1,2}$/.test(code) ? code
        : ["Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown", "Tab"].includes(code) ? code
          : NAMED[e.key] ?? null;
  if (!main) return null;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean);
  // A bare letter as a system-wide hotkey would make it impossible to type.
  if (!/^F\d/.test(main) && !e.ctrlKey && !e.altKey) return null;
  return [...mods, main].join("+");
}

export function ShortcutsDialog() {
  const open = useNib((s) => s.dialog === "shortcuts");
  useOpen(open);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && useNib.setState({ dialog: null })}>
      <Dialog.Portal>
        <Dialog.Overlay className="nib-scrim" />
        <Dialog.Content className="nib-panel nib-dialog" aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}>
          <header>
            <Dialog.Title>Keyboard shortcuts</Dialog.Title>
            <Dialog.Close className="nib-button" aria-label="Close"><X strokeWidth={1.6} /></Dialog.Close>
          </header>
          <div className="nib-columns">
            <Global />
            {GROUPS.map(([name, items]) => (
              <section key={name}>
                <h3>{name}</h3>
                <dl>
                  {items.map(([label, keys]) => (
                    <div key={label}><dt>{label}</dt><dd><Keys keys={keys} /></dd></div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Global() {
  const hotkeys = useNib((s) => s.prefs.hotkeys);
  const refused = useNib((s) => s.refusedHotkeys);
  const [recording, setRecording] = useState<HotkeyAction | null>(null);

  useEffect(() => {
    if (!recording) return;
    // Let go of the current hotkeys, or pressing one would trigger it.
    void setHotkeys({});
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(null);
      const bare = !e.ctrlKey && !e.altKey && !e.shiftKey;
      const next = bare && (e.key === "Backspace" || e.key === "Delete") ? "" : readCombo(e);
      if (next === null) return;
      const current = useNib.getState().prefs.hotkeys;
      // One combination can only do one thing; the newest choice wins.
      const others = Object.fromEntries(Object.entries(current).map(([k, v]) => [k, v === next ? "" : v])) as typeof current;
      setPrefs({ hotkeys: { ...others, [recording]: next } });
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      void registerHotkeys();
    };
  }, [recording]);

  return (
    <section>
      <h3>From any app</h3>
      <dl>
        {(Object.keys(HOTKEYS) as HotkeyAction[]).map((id) => (
          <div key={id}>
            <dt>{HOTKEYS[id].label}</dt>
            <dd>
              <button type="button" className="nib-hotkey" data-recording={recording === id || undefined} data-refused={(refused.includes(id) && recording !== id) || undefined}
                title={refused.includes(id) ? "Another app already uses this" : "Click to change"} onClick={() => setRecording(recording === id ? null : id)}>
                {recording === id ? "Press keys…" : hotkeys[id] ? <Keys keys={hotkeys[id]} /> : "None"}
              </button>
            </dd>
          </div>
        ))}
      </dl>
      <p>Click a shortcut to change it. Backspace removes it.</p>
    </section>
  );
}

/** Hand the hotkeys to Windows and remember which ones were taken already. */
export async function registerHotkeys(): Promise<string[]> {
  const { hotkeys } = useNib.getState().prefs;
  const refused = await setHotkeys(Object.fromEntries(Object.entries(hotkeys).filter(([, v]) => v)));
  useNib.setState({ refusedHotkeys: refused });
  return refused;
}
