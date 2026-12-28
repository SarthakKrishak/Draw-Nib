/** Shortcuts that work from any app, and their default keys. */
export const HOTKEYS = {
  "toggle-draw": { label: "Start or stop drawing", keys: "Ctrl+Shift+Space" },
  pen: { label: "Pen", keys: "Ctrl+Alt+1" },
  highlighter: { label: "Highlighter", keys: "Ctrl+Alt+2" },
  eraser: { label: "Eraser", keys: "Ctrl+Alt+3" },
  arrow: { label: "Arrow", keys: "Ctrl+Alt+4" },
  rectangle: { label: "Rectangle", keys: "Ctrl+Alt+5" },
  text: { label: "Text", keys: "Ctrl+Alt+6" },
  laser: { label: "Laser", keys: "Ctrl+Alt+7" },
  undo: { label: "Undo", keys: "Ctrl+Alt+Z" },
  clear: { label: "Clear screen", keys: "Ctrl+Alt+X" },
  "toggle-ink": { label: "Hide or show drawings", keys: "Ctrl+Alt+H" },
  "toggle-ghost": { label: "Ghost mode", keys: "Ctrl+Alt+G" },
  whiteboard: { label: "Whiteboard", keys: "Ctrl+Alt+B" },
  snip: { label: "Screenshot region", keys: "Ctrl+Alt+S" },
} as const;
export type HotkeyAction = keyof typeof HOTKEYS;
