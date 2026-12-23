// Bundles the Firefox extension into dist/extension (load it from about:debugging).
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const env = existsSync(".env")
  ? Object.fromEntries(
      readFileSync(".env", "utf8")
        .split(/\r?\n/)
        .filter((l) => l.trim() && !l.startsWith("#"))
        .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
    )
  : {};

const out = "dist/extension";
mkdirSync(out, { recursive: true });

await build({
  entryPoints: ["src/extension/background.ts", "src/extension/content.ts", "src/extension/popup.ts"],
  bundle: true,
  format: "iife",
  target: "firefox128",
  outdir: out,
  define: { __GOOGLE_CLIENT_ID__: JSON.stringify(env.VITE_GOOGLE_CLIENT_ID ?? "") },
});

for (const f of ["manifest.json", "popup.html"]) cpSync(`src/extension/${f}`, `${out}/${f}`);
writeFileSync(`${out}/content.css`, readFileSync("src/extension/content.css", "utf8") + readFileSync("src/shared/tone.css", "utf8"));
cpSync("src/app/public/icon.svg", `${out}/icon.svg`);
console.log(`Extension built in ${out}${env.VITE_GOOGLE_CLIENT_ID ? "" : " (no Google client ID yet: see README)"}`);
