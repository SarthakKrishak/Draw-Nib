import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command }) => {
  // Some PCs set NODE_ENV to "development" for everything, which would put
  // React's much slower development version into what people download.
  if (command === "build") process.env.NODE_ENV = "production";
  return {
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
  };
});
