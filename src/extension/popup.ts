import { button, el } from "./dom.ts";
import { send, type Status } from "./messages.ts";

const root = document.getElementById("root")!;

function render(s: Status) {
  if (!s.clientIdSet) {
    root.replaceChildren(
      el("p", { className: "error" }, "No Google client ID was built in. Add it to ", el("b", {}, ".env"), " and run ", el("b", {}, "npm run build:ext"), ". See README."),
      el("p", { className: "muted" }, "Redirect URI to register in Google Cloud: ", el("code", {}, s.redirectUrl)),
    );
    return;
  }
  root.replaceChildren(
    ...(s.error ? [el("p", { className: "error" }, s.error)] : []),
    el("p", {}, `${s.wordCount} words saved, ${s.learntCount} learnt`, ...(s.pending ? [", ", el("b", {}, `${s.pending} waiting to sync`)] : []), "."),
    ...(s.lists.length ? [el("ul", {}, ...s.lists.map((l) => el("li", {}, `${l.name} — ${l.count}/200`)))] : []),
    s.signedIn
      ? el("p", {}, button("secondary", "Sync now", () => act({ kind: "signIn" })), " ", button("secondary", "Sign out", () => act({ kind: "signOut" })))
      : el("p", {}, button("", "Sign in with Google", () => act({ kind: "signIn" }))),
    el("p", { className: "muted" }, "Open a word on Cambridge Dictionary and click ", el("b", {}, "+ Parrot"), " next to a meaning. On one of your Cambridge word lists, use ", el("b", {}, "Import this list"), "."),
  );
}

async function act(req: Parameters<typeof send>[0]) {
  root.textContent = "Working…";
  render(await send<Status>(req));
}

send<Status>({ kind: "status" }).then(render);
