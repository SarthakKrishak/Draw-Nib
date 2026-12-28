import { createRoot } from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/shantell-sans/latin-500.css";
import "@fontsource/shantell-sans/latin-ext-500.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-ext-500.css";
import "@fontsource/ibm-plex-serif/latin-500.css";
import "@fontsource/ibm-plex-serif/latin-ext-500.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-ext-500.css";
import "./page.css";
import "./styles.css";
import { App } from "./App";
import { loadFonts } from "./engine/measure";
import { native } from "./native";

document.documentElement.dataset.native = String(native);

// Text is measured before it is drawn, so the fonts have to be there first.
// They are bundled; the timeout only guards against something going wrong.
void Promise.race([loadFonts(), new Promise((r) => setTimeout(r, 2000))]).then(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
