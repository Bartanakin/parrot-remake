/** npm run mcp:signin: signs in to Google in your browser, once, for the MCP server. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { downloadStore } from "../src/shared/drive.ts";
import { finishSignIn, newVerifier, readClient, signInUrl } from "./google.ts";

const WAIT = 5 * 60 * 1000;

async function main() {
  const client = readClient();
  const state = randomBytes(16).toString("hex");
  const verifier = newVerifier();
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const answer = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Nobody signed in within 5 minutes. Run it again.")), WAIT);
    server.on("request", (req, res) => {
      const query = new URL(req.url ?? "/", redirect).searchParams;
      const ours = query.get("state") === state;
      const code = ours ? query.get("code") : null;
      const error = ours ? query.get("error") : null;
      res.writeHead(code ? 200 : 400, { "Content-Type": "text/plain; charset=utf-8", Connection: "close" });
      res.end(code ? "Signed in. You can close this tab and go back to the terminal." : "Not signed in.");
      if (!code && !error) return; // e.g. the browser asking for an icon
      clearTimeout(timer);
      if (code) resolve(code);
      else reject(new Error(`Google said: ${error}`));
    });
  });

  const url = signInUrl(client, redirect, state, verifier);
  console.log(`Opening Google in your browser. If nothing opens, go to:\n\n${url}\n`);
  const [command, ...args] = { win32: ["rundll32", "url.dll,FileProtocolHandler"], darwin: ["open"] }[process.platform as string] ?? ["xdg-open"];
  spawn(command, [...args, url], { stdio: "ignore", detached: true }).on("error", () => {}).unref();

  try {
    const token = await finishSignIn(client, await answer, redirect, verifier);
    const { store, fileId } = await downloadStore(token);
    if (fileId) console.log(`Signed in. Parrot has ${Object.keys(store.words).length} words in ${store.lists.length} lists.`);
    else console.log("Signed in, but there are no Parrot words in this account. Is it the Google account you use in Parrot, and is the client in the same Google Cloud project?");
  } finally {
    server.close();
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exitCode = 1;
});
