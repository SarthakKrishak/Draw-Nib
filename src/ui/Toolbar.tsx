import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Camera, ChevronUp, EllipsisVertical, Eye, EyeOff, GripVertical, Mouse, Presentation, Redo2, Trash2, Undo2 } from "lucide-react";
import type { Tool } from "../engine/types";
import { GEOS } from "../engine/types";
import { ink, marker, noteColor } from "../engine/palette";
import { pickTool, run, TOOL_NAMES, type ToolId } from "../actions";
import { colorSlot, pageOf, setDrawing, setPrefs, useNib, type Edge } from "../state/store";
import { native, on, releaseFocus } from "../native";
import { NibIcon, ToolIcon } from "./icons";
import { dockAt, dockOffset, homeWork } from "./layout";
import { IconButton, Pop, Side, publishHotAreas, rem, useHotArea, type PopSide } from "./parts";
import { MainMenu } from "./Menus";

const MAIN: ToolId[] = ["select", "draw", "highlight", "eraser", "arrow", "text", "note"];
const MORE: ToolId[] = [...GEOS, "line", "laser"];
const OPPOSITE: Record<Edge, PopSide> = { bottom: "top", top: "bottom", left: "right", right: "left" };

export function Toolbar() {
  const dock = useNib((s) => s.prefs.dock);
  const drawing = useNib((s) => s.drawing);
  const collapse = useNib((s) => s.prefs.collapse);
  const monitors = useNib((s) => s.monitors);
  const menuOpen = useNib((s) => s.open > 0);
  const { peek, open, setInside } = usePeek(menuOpen);
  const expanded = drawing || !collapse || peek;
  const vertical = dock.edge === "left" || dock.edge === "right";

  const ref = useHotArea<HTMLDivElement>();
  const [offset, setOffset] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const work = homeWork(useNib.getState());
      const box = el.getBoundingClientRect();
      setOffset(dockOffset(dock.at, vertical ? work.h : work.w, vertical ? box.height : box.width, rem(8)));
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    return () => watch.disconnect();
  }, [dock, vertical, monitors, ref]);

  useEffect(publishHotAreas, [offset, dock, monitors]);

  return (
    <Side.Provider value={OPPOSITE[dock.edge]}>
      <div
        ref={ref}
        className="nib-toolbar"
        data-edge={dock.edge}
        data-expanded={expanded || undefined}
        style={vertical ? { top: offset } : { left: offset }}
        onPointerEnter={() => setInside(true)}
        onPointerLeave={() => setInside(false)}
        // Pressing a button should not leave another app without the keyboard.
        onClick={() => setTimeout(() => {
          const s = useNib.getState();
          if (!s.drawing && !s.open && !s.dialog) void releaseFocus();
        })}
      >
        {expanded && <Tray />}
        <div className="nib-panel nib-strip">
          <Grip />
          {expanded ? <Tools /> : <Resting onMore={open} />}
        </div>
      </div>
    </Side.Provider>
  );
}

/**
 * The small resting toolbar can be opened without starting to draw. It closes
 * again shortly after the mouse has left it.
 */
function usePeek(hold: boolean) {
  const [peek, setPeek] = useState(false);
  const [inside, setInside] = useState(true);
  const drawing = useNib((s) => s.drawing);

  useEffect(() => on("hover", setInside), []);
  useEffect(() => {
    if (peek) setInside(true);
  }, [peek]);
  useEffect(() => {
    if (!peek || inside || hold) return;
    const t = setTimeout(() => setPeek(false), 900);
    return () => clearTimeout(t);
  }, [peek, inside, hold]);
  useEffect(() => {
    if (drawing) setPeek(false);
  }, [drawing]);
  return { peek, open: () => setPeek(true), setInside };
}

function Grip() {
  const from = useRef<{ x: number; y: number } | null>(null);

  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const box = e.currentTarget.closest(".nib-toolbar")!.getBoundingClientRect();
    from.current = { x: box.x + box.width / 2 - e.clientX, y: box.y + box.height / 2 - e.clientY };
  };
  const drag = (e: ReactPointerEvent) => {
    if (!from.current) return;
    const { monitors, prefs } = useNib.getState();
    const vertical = prefs.dock.edge === "left" || prefs.dock.edge === "right";
    // The grip stays under the pointer along the edge; across it, the pointer
    // alone decides which edge is nearest.
    const p = { x: e.clientX + (vertical ? 0 : from.current.x), y: e.clientY + (vertical ? from.current.y : 0) };
    const next = dockAt(monitors, p, prefs.dock);
    if (next.edge !== prefs.dock.edge) from.current = { x: 0, y: 0 };
    setPrefs({ dock: next });
  };
  const stop = () => void (from.current = null);

  return (
    <div className="nib-grip" title="Drag to move" onPointerDown={start} onPointerMove={drag} onPointerUp={stop} onPointerCancel={stop}>
      <GripVertical strokeWidth={1.6} aria-hidden />
    </div>
  );
}

function Resting({ onMore }: { onMore: () => void }) {
  const color = useNib((s) => ink(s.styles.color));
  const keys = useNib((s) => s.prefs.hotkeys["toggle-draw"]);
  return (
    <>
      <IconButton label="Draw" keys={keys || undefined} className="nib-start" onClick={() => setDrawing(true)}>
        <NibIcon />
        <i style={{ background: color }} />
      </IconButton>
      <IconButton label="More" className="nib-narrow" onClick={onMore}>
        <ChevronUp className="nib-chevron" strokeWidth={1.6} />
      </IconButton>
    </>
  );
}

const currentId = (tool: Tool, geo: string): ToolId => (tool === "geo" ? geo : tool) as ToolId;

function Tools() {
  const drawing = useNib((s) => s.drawing);
  const active = useNib((s) => currentId(s.tool, s.styles.geo));
  const [open, setOpen] = useState(false);
  // The last slot remembers what you took from the popover.
  const [extra, setExtra] = useState<ToolId>(MORE.includes(active) ? active : "rectangle");
  useEffect(() => {
    if (MORE.includes(active)) setExtra(active);
  }, [active]);

  const button = (id: ToolId, after?: () => void) => (
    <IconButton key={id} label={TOOL_NAMES[id].label} keys={TOOL_NAMES[id].key} active={drawing && active === id} className="nib-tool"
      onClick={() => {
        pickTool(id);
        after?.();
      }}>
      <ToolIcon id={id} />
    </IconButton>
  );

  return (
    <>
      <IconButton label="Use your apps" keys="Esc" active={!drawing} className="nib-tool" onClick={() => setDrawing(false)}>
        <Mouse strokeWidth={1.6} />
      </IconButton>
      <hr />
      {MAIN.map((id) => button(id))}
      {button(extra)}
      <Pop open={open} onOpenChange={setOpen} align="end" className="nib-grid"
        trigger={
          <button type="button" className="nib-button nib-narrow" aria-label="More tools" data-open={open || undefined}>
            <ChevronUp className="nib-chevron" strokeWidth={1.6} />
          </button>
        }>
        {MORE.map((id) => button(id, () => setOpen(false)))}
      </Pop>
      <hr />
      <StyleToggle />
    </>
  );
}

function StyleToggle() {
  const show = useNib((s) => s.prefs.showStyles);
  const drawing = useNib((s) => s.drawing);
  const fill = useNib((s) => {
    const slot = colorSlot(s.tool);
    const c = s.styles[slot];
    return slot === "highlightColor" ? marker(c) : slot === "noteColor" ? noteColor(c) : ink(c, s.board === "black");
  });
  return (
    <IconButton label={show && drawing ? "Hide styles" : "Styles"} className="nib-tool" aria-expanded={show}
      onClick={() => {
        setPrefs({ showStyles: drawing ? !show : true });
        if (!drawing) setDrawing(true);
      }}>
      <i className="nib-dot" style={{ background: fill }} />
    </IconButton>
  );
}

function Tray() {
  const canUndo = useNib((s) => pageOf(s).undo.length > 0);
  const canRedo = useNib((s) => pageOf(s).redo.length > 0);
  const some = useNib((s) => pageOf(s).shapes.length > 0);
  const chosen = useNib((s) => s.selected.length > 0);
  const hidden = useNib((s) => s.inkHidden);
  const board = useNib((s) => s.board);
  const news = useNib((s) => s.update !== null);
  return (
    <div className="nib-tray">
      <IconButton label="Undo" keys="Ctrl+Z" disabled={!canUndo} onClick={() => run("undo")}><Undo2 strokeWidth={1.6} /></IconButton>
      <IconButton label="Redo" keys="Ctrl+Shift+Z" disabled={!canRedo} onClick={() => run("redo")}><Redo2 strokeWidth={1.6} /></IconButton>
      <IconButton label={chosen ? "Delete" : "Clear all"} keys="Del" disabled={!some} onClick={() => run(chosen ? "delete" : "clear")}><Trash2 strokeWidth={1.6} /></IconButton>
      <IconButton label={hidden ? "Show drawings" : "Hide drawings"} keys="I" active={hidden} disabled={!some && !hidden} onClick={() => run("toggle-ink")}>
        {hidden ? <EyeOff strokeWidth={1.6} /> : <Eye strokeWidth={1.6} />}
      </IconButton>
      <IconButton label={board === "none" ? "Whiteboard" : "Close board"} active={board !== "none"} onClick={() => run(board === "none" ? "whiteboard" : "no-board")}><Presentation strokeWidth={1.6} /></IconButton>
      {native && <IconButton label="Screenshot region" onClick={() => run("snip")}><Camera strokeWidth={1.6} /></IconButton>}
      <MainMenu>
        <button type="button" className="nib-button" aria-label={news ? "Menu, update available" : "Menu"} data-news={news || undefined}><EllipsisVertical strokeWidth={1.8} /></button>
      </MainMenu>
    </div>
  );
}
