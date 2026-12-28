// Makes the two files Mozilla asks for when it signs the extension: the extension itself, and the source it was built from.
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const run = (command) => execSync(command, { stdio: "inherit" });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

// The source file is made from the last commit, so the extension must be too.
if (git("status", "--porcelain")) throw new Error("There are changes that aren't committed. Commit them first.");

const { version } = JSON.parse(readFileSync("src/extension/manifest.json", "utf8"));
const out = "dist/firefox";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

run("node scripts/build-extension.mjs");
if (!readFileSync("dist/extension/background.js", "utf8").includes(".apps.googleusercontent.com"))
  throw new Error("The extension was built without the Google client ID. Add it to .env (see README).");
run("npx --yes web-ext@10 lint --self-hosted --source-dir dist/extension");
run(`npx --yes web-ext@10 build --source-dir dist/extension --artifacts-dir ${out} --filename parrot-${version}.zip`);

// The client ID is public (it is inside every copy of the extension), but git ignores .env, so reviewers get it here.
const id = readFileSync(".env", "utf8").match(/^VITE_GOOGLE_CLIENT_ID=\s*(\S+)/m)[1];
const notes = `${out}/REVIEWERS.md`;
writeFileSync(
  notes,
  `# Building Parrot ${version}

Needs Node.js 24 or later with npm, on any system. From this folder:

1. npm ci --ignore-scripts
2. VITE_GOOGLE_CLIENT_ID=${id} npm run build:ext

The result in dist/extension is the submitted extension, file for file. esbuild (in package-lock.json) joins the TypeScript files of
src/extension and src/shared; nothing is minified, and no code is loaded from the internet.

The extension saves the dictionary meaning the user picks, with their own notes, to the hidden app folder of the user's own Google Drive.
There is no server of ours in between.
`,
);
execFileSync("git", ["archive", "--format=zip", `--add-file=${notes}`, "-o", `${out}/parrot-${version}-source.zip`, "HEAD"]);
console.log(`\nReady for Mozilla in ${out}:\n  parrot-${version}.zip          the extension\n  parrot-${version}-source.zip   its source`);
