import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const { version } = JSON.parse(readFileSync(here("../package.json"), "utf8")) as { version: string };
const setup = here(`./public/download/Nib-${version}-setup.exe`);
const installer = existsSync(setup) ? readFileSync(setup) : null;

export default defineConfig(({ command }) => {
  // Some PCs set NODE_ENV to "development" for everything, which would put
  // React's much slower development version into what people download.
  if (command === "build") process.env.NODE_ENV = "production";
  return {
    root: here("."),
    plugins: [
      react(),
      {
        // What the page says about the installer is read from the file itself.
        name: "installer-facts",
        transformIndexHtml: (html, { server }) => {
          if (!installer && !server) throw new Error(`There is no installer for ${version} in website/public/download. Run: npm run release`);
          return html
            .replaceAll("__VERSION__", version)
            .replaceAll("__SIZE__", ((installer?.length ?? 0) / 1048576).toFixed(1))
            .replaceAll("__SHA256__", installer ? createHash("sha256").update(installer).digest("hex").toUpperCase() : "(added when the site is built)");
        },
      },
    ],
    server: { port: 4321, strictPort: true, fs: { allow: [here("..")] } },
    build: { outDir: here("./dist"), emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 900, rollupOptions: { input: [here("./index.html"), here("./404.html")] } },
  };
});
