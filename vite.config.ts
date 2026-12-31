import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Every font comes twice: as woff2, and as woff for browsers from before 2016.
 * WebView2 never opens the second one, so leave it out of the installer.
 */
const onlyWoff2: Plugin = {
  name: "only-woff2",
  enforce: "pre",
  transform: (code, id) =>
    /@fontsource.*\.css/.test(id) ? { code: code.replace(/,\s*url\([^)]+\.woff\)\s*format\(["']woff["']\)/g, ""), map: null } : null,
};

export default defineConfig(({ command }) => {
  // Some PCs set NODE_ENV to "development" for everything, which would put
  // React's much slower development version into what people download.
  if (command === "build") process.env.NODE_ENV = "production";
  return {
    plugins: [onlyWoff2, react()],
    clearScreen: false,
    server: {
      port: 1420,
      strictPort: true,
      watch: { ignored: ["**/src-tauri/**", "**/release/**"] },
    },
    build: {
      // WebView2 is evergreen Chromium, so there is nothing older to support.
      target: "chrome120",
      chunkSizeWarningLimit: 1200,
    },
  };
});
