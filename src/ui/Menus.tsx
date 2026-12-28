import { useContext, useEffect, useState, type ReactNode } from "react";
import { Check, ChevronRight } from "lucide-react";
import { ContextMenu as C, DropdownMenu as D } from "radix-ui";
import { run, type Action } from "../actions";
import { toCanvas } from "../canvas/Canvas";
import { getSelected, getShapes, pageOf, select, setBoard, setPrefs, toast, useNib, type Board, type Theme } from "../state/store";
import { getAutostart, setAutostart, native } from "../native";
import { shapeAt } from "../engine/geometry";
import { Side, home, rem, useOpen } from "./parts";

// Radix ships the two kinds of menu separately, but their parts are identical.
type Kit = typeof D;
const asKit = C as unknown as Kit;

function Item({ kit: K, label, keys, action, onSelect, disabled }: {
  kit: Kit; label: string; keys?: string; action?: Action; onSelect?: () => void; disabled?: boolean;
}) {
  return (
    <K.Item className="nib-item" disabled={disabled} onSelect={() => (action ? run(action) : onSelect?.())}>
      <span>{label}</span>
      {keys && <kbd>{keys}</kbd>}
    </K.Item>
  );
}

function Toggle({ kit: K, label, keys, checked, end, onChange }: {
  kit: Kit; label: string; keys?: string; checked: boolean; /** Tick on the right, among items that have none. */ end?: boolean; onChange: (on: boolean) => void;
}) {
  return (
    <K.CheckboxItem className="nib-item" data-check={end ? "end" : "start"} checked={checked} onCheckedChange={onChange} onSelect={(e) => e.preventDefault()}>
      <K.ItemIndicator className="nib-check"><Check strokeWidth={2} /></K.ItemIndicator>
      <span>{label}</span>
      {keys && <kbd>{keys}</kbd>}
    </K.CheckboxItem>
  );
}

function Radio<V extends string>({ kit: K, value, options, onChange }: { kit: Kit; value: V; options: [V, string][]; onChange: (v: V) => void }) {
  return (
    <K.RadioGroup value={value} onValueChange={(v) => onChange(v as V)}>
      {options.map(([v, label]) => (
        <K.RadioItem key={v} className="nib-item" data-check="start" value={v} onSelect={(e) => e.preventDefault()}>
          <K.ItemIndicator className="nib-check"><Check strokeWidth={2} /></K.ItemIndicator>
          <span>{label}</span>
        </K.RadioItem>
      ))}
    </K.RadioGroup>
  );
}

function Sub({ kit: K, label, children }: { kit: Kit; label: string; children: ReactNode }) {
  return (
    <K.Sub>
      <K.SubTrigger className="nib-item"><span>{label}</span><ChevronRight strokeWidth={1.6} /></K.SubTrigger>
      <K.Portal>
        <K.SubContent className="nib-panel nib-menu" sideOffset={rem(-4)} alignOffset={rem(-4)} {...home()}>{children}</K.SubContent>
      </K.Portal>
    </K.Sub>
  );
}

const Line = ({ kit: K }: { kit: Kit }) => <K.Separator className="nib-line" />;

export function MainMenu({ children }: { children: ReactNode }) {
  const side = useContext(Side);
  const [open, setOpen] = useState(false);
  useOpen(open);
  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Trigger asChild>{children}</D.Trigger>
      <D.Portal>
        <D.Content className="nib-panel nib-menu" side={side} align="center" sideOffset={rem(6)} {...home()} onCloseAutoFocus={(e) => e.preventDefault()}>
          <MainItems />
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function MainItems() {
  const { fade, theme, keepTool, collapse, halo, saveShots, hotkeys, updates } = useNib((s) => s.prefs);
  const board = useNib((s) => s.board);
  const hidden = useNib((s) => s.inkHidden);
  const update = useNib((s) => s.update);
  const [autostart, setAuto] = useState(false);
  useEffect(() => void getAutostart().then(setAuto), []);

  const toggleAutostart = (on: boolean) =>
    setAutostart(on).then(setAuto, (e) => toast({ title: "Could not change startup", body: String(e) }));

  return (
    <>
      <EditMenu kit={D} />
      <Sub kit={D} label="Background">
        <Radio<Board> kit={D} value={board} options={[["none", "See-through"], ["white", "Whiteboard"], ["black", "Blackboard"]]} onChange={setBoard} />
      </Sub>
      <Sub kit={D} label="Fading ink">
        <Radio kit={D} value={String(fade)} options={[["0", "Off"], ["2", "After 2 seconds"], ["5", "After 5 seconds"], ["10", "After 10 seconds"]]} onChange={(v) => setPrefs({ fade: Number(v) })} />
      </Sub>
      {native && <Sub kit={D} label="Screenshot">
        <Item kit={D} label="Region" keys={hotkeys.snip} action="snip" />
        <Item kit={D} label="This screen" action="shoot-screen" />
        <Line kit={D} />
        <Toggle kit={D} label="Also save to Pictures" checked={saveShots} onChange={(v) => setPrefs({ saveShots: v })} />
      </Sub>}
      <Line kit={D} />
      <Item kit={D} label={hidden ? "Show drawings" : "Hide drawings"} keys={hotkeys["toggle-ink"]} action="toggle-ink" />
      <Item kit={D} label="Clear screen" keys={hotkeys.clear} action="clear" />
      <Toggle kit={D} end label="Highlight cursor" checked={halo} onChange={(v) => setPrefs({ halo: v })} />
      <Item kit={D} label="Ghost mode" keys={hotkeys["toggle-ghost"]} action="toggle-ghost" />
      <Line kit={D} />
      <Sub kit={D} label="Preferences">
        <Toggle kit={D} label="Keep tool after drawing" keys="Q" checked={keepTool} onChange={(v) => setPrefs({ keepTool: v })} />
        <Toggle kit={D} label="Shrink toolbar when not drawing" checked={collapse} onChange={(v) => setPrefs({ collapse: v })} />
        {native && <Toggle kit={D} label="Start with Windows" checked={autostart} onChange={toggleAutostart} />}
        {native && <Toggle kit={D} label="Look for new versions" checked={updates} onChange={(v) => setPrefs({ updates: v })} />}
        <Line kit={D} />
        <Radio<Theme> kit={D} value={theme} options={[["system", "Same as Windows"], ["light", "Light"], ["dark", "Dark"]]} onChange={(v) => setPrefs({ theme: v })} />
      </Sub>
      <Item kit={D} label="Keyboard shortcuts" action="shortcuts" />
      {native && <Line kit={D} />}
      {native && <Item kit={D} label={update ? `Update to ${update.version}` : "Check for updates"} action="update" />}
      {native && <Item kit={D} label="Quit Nib" action="quit" />}
    </>
  );
}

function EditMenu({ kit }: { kit: Kit }) {
  return <Sub kit={kit} label="Edit"><EditItems kit={kit} /></Sub>;
}

function EditItems({ kit }: { kit: Kit }) {
  const page = useNib(pageOf);
  const none = useNib((s) => s.selected.length === 0);
  return (
    <>
      <Item kit={kit} label="Undo" keys="Ctrl+Z" action="undo" disabled={!page.undo.length} />
      <Item kit={kit} label="Redo" keys="Ctrl+Shift+Z" action="redo" disabled={!page.redo.length} />
      <Line kit={kit} />
      <Item kit={kit} label="Cut" keys="Ctrl+X" action="cut" disabled={none} />
      <Item kit={kit} label="Copy" keys="Ctrl+C" action="copy" disabled={none} />
      <Item kit={kit} label="Paste" keys="Ctrl+V" action="paste" />
      <Item kit={kit} label="Duplicate" keys="Ctrl+D" action="duplicate" disabled={none} />
      <Item kit={kit} label="Delete" keys="Del" action="delete" disabled={none} />
      <Line kit={kit} />
      <Item kit={kit} label="Select all" keys="Ctrl+A" action="select-all" disabled={!page.shapes.length} />
    </>
  );
}

/** Right-click on the canvas while the select tool is active. */
export function CanvasMenu({ children }: { children: ReactNode }) {
  const enabled = useNib((s) => s.drawing && s.tool === "select" && !s.editing);
  const [open, setOpen] = useState(false);
  useOpen(open);
  const kit = asKit;
  const some = useNib((s) => s.selected.length > 0);
  return (
    <C.Root onOpenChange={setOpen}>
      <C.Trigger asChild disabled={!enabled}
        onContextMenu={(e) => {
          if (!enabled) return e.preventDefault();
          const shape = shapeAt(getShapes(), toCanvas(e), 6, true);
          if (!shape) select([]);
          else if (!getSelected().includes(shape)) select([shape.id]);
        }}>
        {children}
      </C.Trigger>
      <C.Portal>
        <C.Content className="nib-panel nib-menu" {...home()} onCloseAutoFocus={(e) => e.preventDefault()}>
          <EditItems kit={kit} />
          {some && (
            <>
              <Line kit={kit} />
              <Item kit={kit} label="Bring to front" keys="]" action="front" />
              <Item kit={kit} label="Send to back" keys="[" action="back" />
            </>
          )}
        </C.Content>
      </C.Portal>
    </C.Root>
  );
}
