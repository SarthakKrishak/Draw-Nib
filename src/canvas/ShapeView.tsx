import { memo, useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import type { ArrowShape, DrawShape, GeoShape, HighlightShape, Shape, TextualShape } from "../engine/types";
import { FONT_FAMILY, LABEL_SIZE, MARKER, STROKE, ink, marker, noteColor, tint } from "../engine/palette";
import { LABEL_PADDING, NOTE_PADDING, NOTE_SIZE, inkLine, noteFontSize, noteHeight, textFontSize } from "../engine/geometry";
import { arrowBody, arrowHead, centerPath, cleanPath, dashedLines, fitDash, geoOutline, inkPath, pathLength, sketchPath, smoothPath } from "../engine/paths";
import { stopEditing, typeText } from "../state/store";

interface Props<T = Shape> {
  shape: T;
  onBlack: boolean;
  editing: boolean;
  erasing: boolean;
}

export const FADE_MS = 700;

export const ShapeView = memo(function ShapeView({ shape, onBlack, editing, erasing }: Props) {
  // How long until it fades is counted from when the animation starts. Working
  // that out again on a later change would make the ink vanish too early.
  const animation = useMemo(
    () => (shape.fadeAt && !editing ? `nib-fade ${FADE_MS}ms ease-in ${shape.fadeAt - Date.now()}ms forwards` : undefined),
    [shape.fadeAt, editing],
  );
  const style: CSSProperties = {
    transform: `translate(${shape.x}px, ${shape.y}px) rotate(${shape.rotation}rad)`,
    opacity: shape.opacity * (erasing ? 0.3 : 1),
    animation,
  };
  return (
    <div className="nib-shape" data-shape={shape.type} style={style}>
      <Body shape={shape} onBlack={onBlack} editing={editing} erasing={erasing} />
    </div>
  );
});

function Body(props: Props) {
  const { shape } = props;
  switch (shape.type) {
    case "draw": return <Draw shape={shape} onBlack={props.onBlack} />;
    case "highlight": return <Highlight shape={shape} />;
    case "arrow": return <Arrow shape={shape} onBlack={props.onBlack} />;
    case "geo": return <Geo {...props} shape={shape} />;
    case "text":
      return (
        <Text shape={shape} editing={props.editing} color={ink(shape.color, props.onBlack)} size={textFontSize(shape)}
          style={{ width: shape.width ?? "max-content" }} />
      );
    case "note": {
      const height = noteHeight(shape);
      return (
        <div className="nib-note" style={{ width: NOTE_SIZE, height, padding: NOTE_PADDING, background: noteColor(shape.color), transform: `scale(${shape.scale})` }}>
          <Text shape={shape} editing={props.editing} color="#1d1d1d" size={noteFontSize(shape)} style={{ width: "100%" }} />
        </div>
      );
    }
  }
}

function Svg({ children }: { children: React.ReactNode }) {
  return <svg className="nib-svg">{children}</svg>;
}

// Paths are worked out again only when the outline itself changes, not when a
// shape is moved, turned or recoloured. That is what keeps dragging a large
// selection smooth.

function Draw({ shape, onBlack }: { shape: DrawShape; onBlack: boolean }) {
  const { points, pen, dash } = shape;
  const width = STROKE[shape.size];
  const color = ink(shape.color, onBlack);
  const filled = shape.closed && shape.fill !== "none";
  const inside = useMemo(() => (filled ? smoothPath(inkLine(points).line, true) : ""), [filled, points]);
  const line = useMemo(
    () => (dash === "draw"
      ? { d: inkPath(points, width, pen, true) }
      : { d: centerPath(points), ...fitDash(pathLength(inkLine(points).line, false), width, dash, false) }),
    [points, pen, dash, width],
  );
  return (
    <Svg>
      {filled && <Fill shape={shape} d={inside} color={color} onBlack={onBlack} />}
      {dash === "draw" ? <path d={line.d} fill={color} /> : <Stroke {...line} color={color} width={width} />}
    </Svg>
  );
}

function Highlight({ shape }: { shape: HighlightShape }) {
  const d = useMemo(() => centerPath(shape.points), [shape.points]);
  return (
    <Svg>
      <path d={d} stroke={marker(shape.color)} strokeWidth={MARKER[shape.size]} strokeOpacity={0.42} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function Stroke({ d, color, width, array, offset }: { d: string; color: string; width: number; array?: string; offset?: number }) {
  return <path d={d} stroke={color} strokeWidth={width} strokeDasharray={array} strokeDashoffset={offset} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
}

function Fill({ shape, d, color, onBlack }: { shape: DrawShape | GeoShape; d: string; color: string; onBlack: boolean }) {
  if (shape.fill === "semi") return <path d={d} fill={color} fillOpacity={0.2} />;
  const pale = tint(shape.color, onBlack);
  if (shape.fill === "solid") return <path d={d} fill={pale} />;
  const id = `hatch-${shape.id}`;
  return (
    <>
      <pattern id={id} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="9" height="9" fill={pale} />
        <line x1="0" y1="0" x2="0" y2="9" stroke={color} strokeWidth="4" strokeOpacity="0.55" />
      </pattern>
      <path d={d} fill={`url(#${id})`} />
    </>
  );
}

function Geo({ shape, onBlack, editing }: Props<GeoShape>) {
  const color = ink(shape.color, onBlack);
  const width = STROKE[shape.size];
  const { geo, w, h, dash, seed } = shape;
  const filled = shape.fill !== "none";
  const { inside, lines } = useMemo(() => {
    const outline = geoOutline(geo, w, h);
    return {
      inside: filled ? cleanPath({ ...outline, inner: [] }) : "",
      lines: dash === "draw" ? [{ d: sketchPath(outline, width, seed) }]
        : dash === "solid" ? [{ d: cleanPath(outline) }]
          : dashedLines(outline, width, dash),
    };
  }, [geo, w, h, dash, seed, width, filled]);
  return (
    <>
      <Svg>
        {filled && <Fill shape={shape} d={inside} color={color} onBlack={onBlack} />}
        {lines.map((line, i) => <Stroke key={i} {...line} color={color} width={dash === "draw" ? width * 0.9 : width} />)}
      </Svg>
      {(shape.text || editing) && (
        <div className="nib-label" style={{ width: shape.w, height: shape.h, padding: LABEL_PADDING, justifyContent: { start: "flex-start", middle: "center", end: "flex-end" }[shape.align] }}>
          <Text shape={shape} editing={editing} color={color} size={LABEL_SIZE[shape.size]} style={{ maxWidth: "100%", minWidth: editing ? 20 : undefined }} />
        </div>
      )}
    </>
  );
}

function Arrow({ shape, onBlack }: { shape: ArrowShape; onBlack: boolean }) {
  const color = ink(shape.color, onBlack);
  const width = STROKE[shape.size];
  const body = arrowBody(shape.end, shape.bend);
  const heads = [arrowHead(shape.headStart, body, false, width), arrowHead(shape.headEnd, body, true, width)];
  return (
    <Svg>
      <Stroke d={body.d} color={color} width={width} {...fitDash(pathLength(body.points, false), width, shape.dash, false)} />
      {heads.map((h, i) => h && <path key={i} d={h.d} stroke={color} strokeWidth={width} fill={h.filled ? color : "none"} strokeLinecap="round" strokeLinejoin="round" />)}
    </Svg>
  );
}

/**
 * Text is laid out by a normal element. While editing, a textarea lies exactly
 * on top of it with identical metrics, so nothing jumps when typing starts.
 */
function Text({ shape, editing, color, size, style }: { shape: TextualShape; editing: boolean; color: string; size: number; style: CSSProperties }) {
  const text = shape.text === "" || shape.text.endsWith("\n") ? `${shape.text}\u200b` : shape.text;
  return (
    <div
      className="nib-text"
      style={{
        ...style, color, fontSize: size, fontFamily: FONT_FAMILY[shape.font],
        textAlign: ({ start: "left", middle: "center", end: "right" } as const)[shape.align],
      }}
    >
      <span style={editing ? { visibility: "hidden" } : undefined}>{text}</span>
      {editing && <Editor shape={shape} />}
    </div>
  );
}

function Editor({ shape }: { shape: TextualShape }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <textarea
      ref={ref}
      value={shape.text}
      spellCheck={false}
      onChange={(e) => typeText(shape.id, e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          stopEditing();
        }
      }}
    />
  );
}
