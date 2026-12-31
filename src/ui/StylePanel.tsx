import { useState } from "react";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { Slider } from "radix-ui";
import { useShallow } from "zustand/react/shallow";
import type { Align, Color, Shape, Styles, Tool } from "../engine/types";
import { ALIGNS, COLORS, DASHES, FILLS, FONTS, GEOS, HEADS, SIZES } from "../engine/types";
import { FONT_FAMILY, ink, isHex, marker, noteColor } from "../engine/palette";
import { TOOL_NAMES } from "../actions";
import { colorSlot, pageOf, setStyle, useNib, type State } from "../state/store";
import { DASH_ICONS, FILL_ICONS, GeoIcon, HeadIcon } from "./icons";
import { IconButton, Pop } from "./parts";

type Key = "color" | "opacity" | "fill" | "dash" | "size" | "font" | "align" | "geo" | "heads";

const ALL: Record<string, Key[]> = {
  draw: ["color", "opacity", "fill", "dash", "size"],
  highlight: ["color", "opacity", "size"],
  geo: ["color", "opacity", "fill", "dash", "size", "font", "align", "geo"],
  arrow: ["color", "opacity", "dash", "size", "heads"],
  line: ["color", "opacity", "dash", "size"],
  text: ["color", "opacity", "size", "font", "align"],
  note: ["color", "opacity", "size", "font", "align"],
  select: ["color", "opacity", "size"],
};

const ALIGN_ICONS: Record<Align, typeof AlignLeft> = { start: AlignLeft, middle: AlignCenter, end: AlignRight };
const ALIGN_NAMES: Record<Align, string> = { start: "Align left", middle: "Align centre", end: "Align right" };
const title = (s: string) => s[0].toUpperCase() + s.slice(1).replace("-", " ");

/** The value shared by all shapes, or null when they differ. */
function common<K extends keyof Styles>(shapes: Shape[], key: K, fallback: Styles[K]): Styles[K] | null {
  const values = new Set(shapes.filter((s) => key in s).map((s) => (s as unknown as Styles)[key]));
  return values.size === 0 ? fallback : values.size === 1 ? [...values][0] : null;
}

/**
 * What the panel shows, as plain values. The shapes change with every move of
 * the mouse while drawing or dragging, but these do not, and the panel is by far
 * the largest thing there would be to redraw.
 */
function shown(s: State) {
  const { styles, editing, tool } = s;
  const ids = new Set(editing ? [editing] : s.selected);
  const shapes = ids.size ? pageOf(s).shapes.filter((x) => ids.has(x.id)) : [];
  const kinds: (Tool | Shape["type"])[] = shapes.length ? [...new Set(shapes.map((x) => x.type))] : [tool];
  const slot = colorSlot(kinds[0]);
  const value = <K extends keyof Styles>(key: K) => common(shapes, key, styles[key]);
  return {
    kinds: kinds.join(),
    slot,
    color: common(shapes, "color", styles[slot]),
    opacity: value("opacity") ?? styles.opacity,
    fill: value("fill"),
    dash: value("dash"),
    size: value("size"),
    font: value("font"),
    align: value("align"),
    geo: value("geo"),
    headStart: value("headStart"),
    headEnd: value("headEnd"),
  };
}

export function StylePanel() {
  const { kinds, slot, color, opacity, ...values } = useNib(useShallow(shown));
  const onBlack = useNib((s) => s.board === "black");

  const has = (key: Key) => kinds.split(",").some((k) => ALL[k]?.includes(key));
  if (!has("color")) return null;

  const paint = (c: Color) => (slot === "highlightColor" ? marker(c) : slot === "noteColor" ? noteColor(c) : ink(c, onBlack));
  const text = has("font");

  return (
    <div className="nib-panel nib-styles" data-side-panel>
      <section>
        <div className="nib-row nib-colors">
          {COLORS.map((c) => (
            <IconButton key={c} label={title(c)} side="left" active={color === c} onClick={() => setStyle({ color: c })}>
              <i className="nib-swatch" data-edge={c === "white" ? "light" : c === "black" && !onBlack ? "dark" : undefined} style={{ background: paint(c) }} />
            </IconButton>
          ))}
          <CustomColor color={color} />
        </div>
        <Slider.Root className="nib-slider" min={0.1} max={1} step={0.05} value={[opacity]} onValueChange={([v]) => setStyle({ opacity: v })} aria-label="Opacity">
          <Slider.Track><Slider.Range /></Slider.Track>
          <Slider.Thumb aria-label="Opacity" />
        </Slider.Root>
      </section>

      <section>
        {has("fill") && <Row name="fill" items={FILLS} value={values.fill} label={(v) => `Fill — ${v}`}>{(v) => FILL_ICONS[v]}</Row>}
        {has("dash") && <Row name="dash" items={DASHES} value={values.dash} label={(v) => `Line — ${v}`}>{(v) => DASH_ICONS[v]}</Row>}
        <Row name="size" items={SIZES} value={values.size} label={(v) => ({ s: "Small", m: "Medium", l: "Large", xl: "Extra large" })[v]}>
          {(v) => <b>{v.toUpperCase()}</b>}
        </Row>
      </section>

      {text && (
        <section>
          <Row name="font" items={FONTS} value={values.font} label={(v) => `Font — ${v}`}>{(v) => <b style={{ fontFamily: FONT_FAMILY[v], fontSize: "0.9375rem" }}>Aa</b>}</Row>
          <Row name="align" items={ALIGNS} value={values.align} label={(v) => ALIGN_NAMES[v]}>
            {(v) => {
              const Icon = ALIGN_ICONS[v];
              return <Icon strokeWidth={1.6} />;
            }}
          </Row>
        </section>
      )}

      {has("geo") && (
        <section>
          <Choice label="Shape" items={GEOS} value={values.geo} name={(g) => TOOL_NAMES[g].label} onChange={(geo) => setStyle({ geo })} icon={(g) => <GeoIcon geo={g} />} />
        </section>
      )}
      {has("heads") && (
        <section>
          <div className="nib-choice">
            <span>Arrows</span>
            <Heads which="headStart" value={values.headStart} />
            <Heads which="headEnd" value={values.headEnd} />
          </div>
        </section>
      )}
    </div>
  );
}

function Row<K extends "fill" | "dash" | "size" | "font" | "align">({ name, items, value, label, children }: {
  name: K;
  items: readonly Styles[K][];
  value: Styles[K] | null;
  label: (v: Styles[K]) => string;
  children: (v: Styles[K]) => React.ReactNode;
}) {
  return (
    <div className="nib-row">
      {items.map((v) => (
        <IconButton key={v} label={label(v)} side="left" active={value === v} onClick={() => setStyle({ [name]: v })}>{children(v)}</IconButton>
      ))}
    </div>
  );
}

function CustomColor({ color }: { color: Color | null }) {
  const custom = isHex(color) ? color : null;
  return (
    <label className="nib-button nib-custom" title="Custom colour" data-active={!!custom || undefined}>
      <i className="nib-swatch" style={custom ? { background: custom } : undefined} data-rainbow={!custom || undefined} />
      <input type="color" aria-label="Custom colour" value={custom ?? "#7c5cff"} onChange={(e) => isHex(e.target.value) && setStyle({ color: e.target.value })} />
    </label>
  );
}

function Choice<V extends string>({ label, items, value, name, icon, onChange }: {
  label: string; items: readonly V[]; value: V | null; name: (v: V) => string; icon: (v: V) => React.ReactNode; onChange: (v: V) => void;
}) {
  return (
    <div className="nib-choice">
      <span>{label}</span>
      <Picker items={items} value={value} name={name} icon={icon} onChange={onChange} label={label} />
    </div>
  );
}

function Heads({ which, value }: { which: "headStart" | "headEnd"; value: Styles["headEnd"] | null }) {
  const start = which === "headStart";
  return (
    <Picker items={HEADS} value={value} label={start ? "Arrow start" : "Arrow end"} name={(h) => title(h)} onChange={(h) => setStyle({ [which]: h })}
      icon={(h) => <HeadIcon head={h} start={start} />} />
  );
}

function Picker<V extends string>({ items, value, name, icon, onChange, label }: {
  items: readonly V[]; value: V | null; name: (v: V) => string; icon: (v: V) => React.ReactNode; onChange: (v: V) => void; label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Pop open={open} onOpenChange={setOpen} side="left" align="start" className="nib-grid"
      trigger={<button type="button" className="nib-button" aria-label={label} data-open={open || undefined}>{value ? icon(value) : <b>–</b>}</button>}>
      {items.map((v) => (
        <IconButton key={v} label={name(v)} side="top" active={v === value} onClick={() => { onChange(v); setOpen(false); }}>{icon(v)}</IconButton>
      ))}
    </Pop>
  );
}
