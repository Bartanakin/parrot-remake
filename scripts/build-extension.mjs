// Bundles the Firefox extension into dist/extension (load it from about:debugging).
import { build } from "esbuild";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const env = existsSync(".env")
  ? Object.fromEntries(
      readFileSync(".env", "utf8")
        .split(/\r?\n/)
        .filter((l) => l.trim() && !l.startsWith("#"))
        .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
    )
  : {};

env.VITE_GOOGLE_CLIENT_ID ??= process.env.VITE_GOOGLE_CLIENT_ID;

const out = "dist/extension";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: ["src/extension/background.ts", "src/extension/content.ts", "src/extension/popup.ts"],
  bundle: true,
  format: "iife",
  target: "firefox140",
  outdir: out,
  define: { __GOOGLE_CLIENT_ID__: JSON.stringify(env.VITE_GOOGLE_CLIENT_ID ?? "") },
});

// The same line endings on every computer: Mozilla's reviewers rebuild the extension and compare it with ours.
const text = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
for (const f of ["manifest.json", "popup.html"]) writeFileSync(`${out}/${f}`, text(`src/extension/${f}`));
writeFileSync(`${out}/content.css`, text("src/extension/content.css") + text("src/shared/tone.css"));
writeFileSync(`${out}/icon.svg`, text("src/app/public/icon.svg"));
console.log(`Extension built in ${out}${env.VITE_GOOGLE_CLIENT_ID ? "" : " (no Google client ID yet: see docs/own-server.md)"}`);
