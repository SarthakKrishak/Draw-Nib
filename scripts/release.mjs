// Prepares a new version of Nib:
//
//   npm run release -- 1.1.0 "One sentence about what is new."
//
// Builds and signs the installer, puts it on the website together with
// latest.json (the file installed copies of Nib look at), and packs the website
// ready to upload. Nobody sees anything until that upload.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = "https://drawnib.vercel.app";
const KEY = join(homedir(), ".tauri", "nib.key");
const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...p) => join(root, ...p);

const fail = (message) => { throw new Error(message); };
const parts = (v) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);
const newer = (a, b) => { const [x, y] = [parts(a), parts(b)]; const i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i]; };
const node = (file, args, env = {}) => {
  const { status } = spawnSync(process.execPath, [at("node_modules", file), ...args], { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  if (status !== 0) fail(`${file} stopped with an error.`);
};
const setVersion = (version) => {
  for (const name of ["package.json", "package-lock.json"]) {
    const json = JSON.parse(readFileSync(at(name), "utf8"));
    json.version = version;
    if (json.packages?.[""]) json.packages[""].version = version;
    writeFileSync(at(name), `${JSON.stringify(json, null, 2)}\n`);
  }
};

async function release(version, notes) {
  if (!parts(version ?? "") || !notes) fail('Say which version and what is new: npm run release -- 1.1.0 "Faster, and a new pen."');
  if (!existsSync(KEY)) fail(`The signing key is missing: ${KEY}\nInstalled copies of Nib only accept updates signed with it.`);

  const live = await fetch(`${SITE}/latest.json`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : r.status === 404 ? null : fail(`${SITE} answered ${r.status}.`)));
  if (live && !newer(version, live.version)) fail(`${live.version} is already out, so ${version} would reach nobody. Pick a higher number.`);

  const before = JSON.parse(readFileSync(at("package.json"), "utf8")).version;
  setVersion(version);
  try {
    node("vitest/vitest.mjs", ["run"]);
    node("@tauri-apps/cli/tauri.js", ["build", "--bundles", "nsis", "--config", '{"bundle":{"createUpdaterArtifacts":true}}'], { TAURI_SIGNING_PRIVATE_KEY: KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" });
  } catch (error) {
    setVersion(before);
    throw error;
  }

  const built = at("src-tauri/target/release/bundle/nsis", `Nib_${version}_x64-setup.exe`);
  const name = `Nib-${version}-setup.exe`;
  const downloads = at("website/public/download");
  mkdirSync(at("release"), { recursive: true });
  mkdirSync(downloads, { recursive: true });
  for (const old of readdirSync(downloads)) if (/^Nib-[\d.]+-setup\.exe$/.test(old)) rmSync(join(downloads, old));
  copyFileSync(built, at("release", name));
  copyFileSync(built, join(downloads, name));
  writeFileSync(at("website/public/latest.json"), `${JSON.stringify({
    version,
    notes,
    pub_date: new Date().toISOString(),
    platforms: { "windows-x86_64": { url: `${SITE}/download/${name}`, signature: readFileSync(`${built}.sig`, "utf8").trim() } },
  }, null, 2)}\n`);

  node("typescript/bin/tsc", []);
  node("vite/bin/vite.js", ["build", "-c", "website/vite.config.ts"]);
  const zip = at("website/nib-site.zip");
  const { status } = spawnSync("C:\\Windows\\System32\\tar.exe", ["-a", "-c", "-f", zip, "-C", at("website/dist"), ...readdirSync(at("website/dist"))], { stdio: "inherit" });
  if (status !== 0) fail("Could not pack the website.");

  console.log(`
Nib ${version} is ready, but not out yet.

To publish it, go to https://vercel.com/new and upload
  ${zip}
choose "Deploy to an existing project instead", and pick drawnib.
Installed copies notice within about four hours, or when they next start.`);
}

release(...process.argv.slice(2)).catch((error) => {
  console.error(`\n${error.message}`);
  process.exit(1);
});
