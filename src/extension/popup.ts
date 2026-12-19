import { send, type Status } from "./messages.ts";

const root = document.getElementById("root")!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function render(s: Status) {
  if (!s.clientIdSet) {
    root.innerHTML = `<p class="error">No Google client ID was built in. Add it to <b>.env</b> and run <b>npm run build:ext</b>. See README.</p>
      <p class="muted">Redirect URI to register in Google Cloud:<br><code>${esc(s.redirectUrl)}</code></p>`;
    return;
  }
  root.innerHTML = `
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ""}
    <p>${s.wordCount} words saved, ${s.learntCount} learnt${s.pending ? `, <b>${s.pending} waiting to sync</b>` : ""}.</p>
    ${s.lists.length ? `<ul>${s.lists.map((l) => `<li>${esc(l.name)} — ${l.count}/200</li>`).join("")}</ul>` : ""}
    <p>${s.signedIn ? `<button class="secondary" id="sync">Sync now</button> <button class="secondary" id="out">Sign out</button>` : `<button id="in">Sign in with Google</button>`}</p>
    <p class="muted">Open a word on Cambridge Dictionary and click <b>+ Parrot</b> next to a meaning. On one of your Cambridge word lists, use <b>Import this list</b>.</p>
    <p class="muted">Redirect URI for Google Cloud: <code>${esc(s.redirectUrl)}</code></p>`;
  document.getElementById("in")?.addEventListener("click", () => act({ kind: "signIn" }));
  document.getElementById("sync")?.addEventListener("click", () => act({ kind: "signIn" }));
  document.getElementById("out")?.addEventListener("click", () => act({ kind: "signOut" }));
}

async function act(req: Parameters<typeof send>[0]) {
  root.textContent = "Working…";
  render(await send<Status>(req));
}

send<Status>({ kind: "status" }).then(render);
