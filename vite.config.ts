import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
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
});
