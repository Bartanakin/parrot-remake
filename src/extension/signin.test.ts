import assert from "node:assert/strict";
import { test } from "node:test";
import { type Pass, readPass, tabSignIn } from "./signin.ts";

const PAGE = "https://parrot.example/firefox/signed-in";
const google = () => new URL("https://accounts.google.com/o/oauth2/v2/auth?client_id=x");
const rest = () => new Promise((r) => setTimeout(r, 5));

function phone(patience = { asking: 1000, quiet: 1000 }) {
  const opened: { url: URL; active: boolean }[] = [];
  const [closed, shown]: number[][] = [[], []];
  const late: Pass[] = [];
  let state: string | undefined;
  let updated: (id: number, change: { url?: string }) => Promise<void>;
  let removed: (id: number) => void;
  const tabs = {
    create: async (t: { url: string; active: boolean }) => ({ id: opened.push({ url: new URL(t.url), active: t.active }) + 100 }),
    remove: async (id: number) => (closed.push(id), removed(id)),
    update: async (id: number) => void shown.push(id),
    query: async () => [{ id: 7 }],
    onUpdated: { addListener: (f: typeof updated) => (updated = f) },
    onRemoved: { addListener: (f: typeof removed) => (removed = f) },
  };
  const start = () => tabSignIn({ tabs: tabs as never, returnTo: PAGE, expected: { get: async () => state, set: async (s) => void (state = s) }, late: (p) => late.push(p), patience });
  return { opened, closed, shown, late, start, signIn: start(), back: (hash: string, id = 101, page = PAGE) => updated(id, { url: `${page}#${hash}` }), close: (id: number) => removed(id) };
}

test("a sign-in through a tab gives the pass, closes the tab and returns to the page", async () => {
  const p = phone();
  const pass = p.signIn(google(), false);
  await rest();
  const { url, active } = p.opened[0];
  assert.equal(url.searchParams.get("redirect_uri"), PAGE);
  assert.equal(active, true);
  await p.back(`access_token=abc&expires_in=3600&state=${url.searchParams.get("state")}`);
  assert.equal((await pass).value, "abc");
  assert.deepEqual([p.closed, p.shown], [[101], [7]]);
});

test("a pass that Parrot didn't ask for is ignored", async () => {
  const p = phone({ asking: 40, quiet: 40 });
  const pass = p.signIn(google(), false);
  const refused = assert.rejects(pass, /in time/);
  await rest();
  await p.back("access_token=stranger&state=wrong");
  await p.back(`access_token=stranger&state=${p.opened[0].url.searchParams.get("state")}`, 101, "https://elsewhere.example/firefox/signed-in");
  await refused;
  assert.deepEqual(p.late, []);
});

test("a quiet renewal stays behind the page, and says when Google wants to ask something", async () => {
  const p = phone();
  const refused = assert.rejects(p.signIn(google(), true), /interaction_required/);
  await rest();
  assert.equal(p.opened[0].active, false);
  await p.back(`error=interaction_required&state=${p.opened[0].url.searchParams.get("state")}`);
  await refused;
  assert.deepEqual(p.shown, []);
});

test("closing the sign-in tab ends the wait", async () => {
  const p = phone();
  const refused = assert.rejects(p.signIn(google(), false), /closed/);
  await rest();
  p.close(101);
  await refused;
});

test("a sign-in still counts if Firefox stopped the extension meanwhile", async () => {
  const p = phone({ asking: 30, quiet: 30 });
  const first = p.signIn(google(), false).catch(() => {});
  await rest();
  p.start(); // the extension wakes up again and remembers only what was stored
  await p.back(`access_token=abc&state=${p.opened[0].url.searchParams.get("state")}`);
  assert.equal(p.late[0].value, "abc");
  await first;
});

test("the pass counts as over a minute early", () => {
  assert.deepEqual(readPass(`${PAGE}#access_token=a&expires_in=100`, 0), { value: "a", expiresAt: 40_000 });
});
