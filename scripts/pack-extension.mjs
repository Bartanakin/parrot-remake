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
  throw new Error("The extension was built without the Google client ID. Add it to .env (see docs/own-server.md).");
run("npx --yes web-ext@10 lint --self-hosted --source-dir dist/extension");
run(`npx --yes web-ext@10 build --source-dir dist/extension --artifacts-dir ${out} --filename parrot-${version}.zip`);

// The client ID is public (it is inside every copy of the extension), but git ignores .env, so reviewers get it here.
const id = readFileSync(".env", "utf8").match(/^VITE_GOOGLE_CLIENT_ID=\s*(\S+)/m)[1];
const notes = `${out}/REVIEWERS.md`;
writeFileSync(
  notes,
  `# Building Parrot ${version}

## What you need

- Any 64-bit Windows, macOS or Linux, and an internet connection for step 1.
- Node.js 24 or later, which includes npm 11 or later. Install it from https://nodejs.org/en/download and check with "node -v" and "npm -v".
- Nothing else: esbuild, which does the build, is installed by step 1 in the version fixed in package-lock.json.

## Steps, from the folder with this file

1. Install the build tools:
   npm ci --ignore-scripts
2. Build. The ID is public: it tells Google which app is asking.
   macOS or Linux:
   VITE_GOOGLE_CLIENT_ID=${id} npm run build:ext
   Windows (PowerShell):
   $env:VITE_GOOGLE_CLIENT_ID="${id}"; npm run build:ext

The result in dist/extension is the submitted extension, file for file. The build script is scripts/build-extension.mjs. It joins the
TypeScript files of src/extension and src/shared; nothing is minified, and no code is loaded from the internet.
The other folders are the web app and its server, which are not part of the extension.

## What it does with data

The extension saves the dictionary meaning the user picks, with their own notes and photos, straight to the hidden app folder of the
user's own Google Drive. The words never pass through a server of ours.
Firefox for Android has no identity.launchWebAuthFlow, so there the Google sign-in opens in a tab and comes back to
https://parrot.bartanakin.workers.dev/firefox/signed-in. The access token is after the "#" of that address, which browsers don't send to
the server; the extension reads it from the tab's address and closes the tab.
`,
);
execFileSync("git", ["archive", "--format=zip", `--add-file=${notes}`, "-o", `${out}/parrot-${version}-source.zip`, "HEAD"]);
console.log(`\nReady for Mozilla in ${out}:\n  parrot-${version}.zip          the extension\n  parrot-${version}-source.zip   its source`);
