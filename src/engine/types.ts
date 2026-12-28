export interface Vec {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** x, y and pen pressure (0 to 1), relative to the shape's origin. */
export type InkPoint = [number, number, number];

export const COLORS = [
  "black", "grey", "light-violet", "violet",
  "blue", "light-blue", "yellow", "orange",
  "green", "light-green", "light-red", "red",
  "white", "pink", "teal",
] as const;
export type NamedColor = (typeof COLORS)[number];
export type Color = NamedColor | `#${string}`;

export const SIZES = ["s", "m", "l", "xl"] as const;
export type Size = (typeof SIZES)[number];

export const FILLS = ["none", "semi", "solid", "pattern"] as const;
export type Fill = (typeof FILLS)[number];

export const DASHES = ["draw", "dashed", "dotted", "solid"] as const;
export type Dash = (typeof DASHES)[number];

export const FONTS = ["draw", "sans", "serif", "mono"] as const;
export type Font = (typeof FONTS)[number];

export const ALIGNS = ["start", "middle", "end"] as const;
export type Align = (typeof ALIGNS)[number];

export const HEADS = ["none", "arrow", "triangle", "dot", "bar"] as const;
export type Head = (typeof HEADS)[number];

export const GEOS = [
  "rectangle", "ellipse", "triangle", "diamond",
  "hexagon", "pill", "rhombus", "star",
  "cloud", "heart", "x-box", "check-box",
  "arrow-left", "arrow-up", "arrow-down", "arrow-right",
] as const;
export type Geo = (typeof GEOS)[number];

interface Base {
  id: string;
  x: number;
  y: number;
  /** Radians, around the shape's origin. */
  rotation: number;
  opacity: number;
  color: Color;
  size: Size;
  /** Fading ink: the time (Date.now) at which the shape starts to vanish. */
  fadeAt?: number;
}

export interface DrawShape extends Base {
  type: "draw";
  points: InkPoint[];
  /** Real pen pressure was recorded, so there is no need to simulate it. */
  pen: boolean;
  /** The stroke ends where it began, so it can be filled. */
  closed: boolean;
  dash: Dash;
  fill: Fill;
}

export interface HighlightShape extends Base {
  type: "highlight";
  points: InkPoint[];
}

export interface GeoShape extends Base {
  type: "geo";
  geo: Geo;
  w: number;
  h: number;
  dash: Dash;
  fill: Fill;
  font: Font;
  align: Align;
  text: string;
  /** Keeps the hand-drawn wobble stable. */
  seed: number;
}

export interface ArrowShape extends Base {
  type: "arrow";
  /** The end point, relative to the start. */
  end: Vec;
  /** How far the middle is pushed sideways. */
  bend: number;
  headStart: Head;
  headEnd: Head;
  dash: Dash;
}

export interface TextShape extends Base {
  type: "text";
  text: string;
  font: Font;
  align: Align;
  scale: number;
  /** Fixed wrapping width, or null to grow with the text. */
  width: number | null;
}

export interface NoteShape extends Base {
  type: "note";
  text: string;
  font: Font;
  align: Align;
  scale: number;
}

export type Shape = DrawShape | HighlightShape | GeoShape | ArrowShape | TextShape | NoteShape;
export type TextualShape = GeoShape | TextShape | NoteShape;

export const isTextual = (s: Shape): s is TextualShape =>
  s.type === "geo" || s.type === "text" || s.type === "note";

/** Everything the style panel controls. */
export interface Styles {
  color: Color;
  /** Highlighter and notes keep a colour of their own. */
  highlightColor: Color;
  noteColor: Color;
  opacity: number;
  size: Size;
  fill: Fill;
  dash: Dash;
  font: Font;
  align: Align;
  geo: Geo;
  headStart: Head;
  headEnd: Head;
}

export type Tool =
  | "select" | "draw" | "highlight" | "eraser" | "laser"
  | "arrow" | "line" | "text" | "note" | "geo" | "snip";
