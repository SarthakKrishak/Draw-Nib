# Nib

Draw, highlight and write on top of anything on your Windows screen. It behaves
like Epic Pen and looks like tldraw.

## Using it

Nib's toolbar floats at the edge of your screen. Your apps work normally until
you pick a tool; then you can draw on top of anything, on any monitor.

| Do this | To |
| --- | --- |
| Click a tool, or `Ctrl+Shift+Space` | start drawing |
| `Esc`, or the mouse button on the toolbar | go back to your apps (the ink stays) |
| Drag the grip | move the toolbar to any edge of any monitor |
| Right-drag | erase, whichever tool you are holding |
| `?` | see every shortcut, and change the global ones |

From any app: `Ctrl+Alt+1` to `7` pick the pen, highlighter, eraser, arrow,
rectangle, text and laser, `Ctrl+Alt+Z` undoes, `Ctrl+Alt+X` clears the screen, `Ctrl+Alt+H` hides the ink,
`Ctrl+Alt+G` hides the toolbar, `Ctrl+Alt+B` opens a whiteboard and
`Ctrl+Alt+S` takes a screenshot of a region.

Tools: select, draw, highlighter, eraser, arrow, line, text, sticky notes,
sixteen shapes and a laser pointer. Everything you draw stays editable: click it
with Select to move, resize, rotate, recolour or relabel it. Fading ink, cursor
highlighting, theme, start-with-Windows and shrinking the toolbar while you are
not drawing are in the `⋮` menu.

Drawings are kept until you clear them or quit. They are not saved to disk; use
a screenshot to keep one. Screenshots go to the clipboard and `Pictures\Nib`.

## Working on it

Needs [Node](https://nodejs.org) 22+, [Rust](https://rustup.rs) and the
Microsoft C++ build tools.

```sh
npm install
npm run app       # run the app with live reload
npm test          # unit tests for the drawing engine and state
cargo test --manifest-path src-tauri/Cargo.toml   # and for the native half
npm run tauri build   # build an installer to try, without releasing it
```

The installer lands in `src-tauri/target/release/bundle/nsis/`.
`npm run dev` opens just the interface at http://localhost:1420, which is handy
for design work.

### How it fits together

One transparent window covers every monitor. Windows can only make a whole
window clickable or not, so `src-tauri/src/overlay.rs` watches the cursor and
flips that switch: while you use your apps, only Nib's own buttons take clicks.

| Path | What it does |
| --- | --- |
| `src/engine/` | Shapes, paths, hit testing, resizing. No React, no state. |
| `src/state/` | The store (sheets, undo, settings) and what each tool does. |
| `src/canvas/` | Draws the shapes, selection, laser and cursor halo. |
| `src/ui/` | Toolbar, style panel, menus, shortcuts, toasts. |
| `src/actions.ts` | Every command, shared by keys, menus, tray and hotkeys. |
| `src/native.ts` | The only file that talks to Rust. |
| `src/updates.ts` | When to look for a new version, and what to say about it. |
| `src-tauri/src/` | Overlay window, screenshots, tray, hotkeys, updates, recovery from a crashed page. |

Change the window's style only through `overlay.rs`. Tauri's own window setters
rebuild the style bits and would break click-through.

## Website

The site lives in `website/`. It is plain HTML with a little TypeScript, and it loads Nib's real canvas and toolbar on top of the page so visitors can draw on it.

| Path | What it is |
| --- | --- |
| `website/index.html` | All the text |
| `website/src/thread.ts` | The line of ink that follows the scroll, and its route |
| `website/src/demos.ts` | Test pad, live arrow, keyboard, drawing/working switch |
| `website/src/overlay.tsx` | Nib itself, on the page |
| `website/public/download/` | The installer people download (made by a release) |
| `website/public/latest.json` | The newest version, read by installed copies (made by a release) |
| `vercel.json` | How Vercel builds the site, and its security and cache headers |

```
npm run site         # preview at http://localhost:4321
npm run site:build   # build to website/dist
```

Every push to `main` on GitHub is built and published by Vercel (project `drawnib`)
in about a minute. If a build fails, the site stays as it was.

The live site is https://nib.imaginum.in. The older address https://drawnib.vercel.app
forwards there and has to keep working: copies up to 1.0.2 look for updates only at
it. Later ones try the main address first and fall back to the older one.

## Releasing a new version

```sh
npm run release -- 1.1.0 "One sentence about what is new."
git add -A
git commit -m "Nib 1.1.0"
git push
```

The first command runs the tests, builds and signs the installer, and puts it on
the website with `latest.json`. Nobody sees anything until you push.

Every copy of Nib from 1.0.1 on reads `latest.json` ten seconds after it starts
and every four hours. If the version there is higher than its own, it shows
"Nib 1.1.0 is here" with your sentence, **Update now** and **Later**. Update now
downloads the installer, checks its signature, installs it and reopens Nib.
Later asks again after a day. Nothing is shown while someone is drawing or has
hidden the toolbar. Version 1.0.0 had no update check and has to be replaced by
hand once.

**Keep the signing key safe.** It is `.tauri\nib.key` in your Windows user folder,
outside this project. Installed copies only accept updates signed with it, so if
it is lost they can never be updated again, and if someone else gets it they can
sign a fake update. Keep a copy somewhere private and never put it in Git.
