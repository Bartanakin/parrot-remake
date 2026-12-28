import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { build } from "esbuild";
import { convertV4MiniflareOptions, Miniflare, Response as MfResponse } from "miniflare";
import type { Store } from "../src/shared/types.ts";

/** The real server in Cloudflare's own runtime, with a pretend Google and a pretend Claude. */
const HOME = "https://parrot.test";
const CLAUDE = "https://claude.ai/oauth/test-client";
const STRANGER = "https://stranger.example/client";
const BACK = "https://claude.ai/api/mcp/auth_callback";

const emptyParrot = (word: string): Store => ({
  version: 1, updatedAt: "2026-01-01", lists: [{ id: `list-${word}`, name: word, createdAt: "2026-01-01" }], words: {}, scratch: { S: { id: "S", text: word, addedAt: "2026-07-01T10:00:00.000Z" } },
});
/** Each person's Drive, by name. Google's tokens carry the name: access-ann-1, lasting-ann. */
let drives: Record<string, Store> = {};
let ended = new Set<string>();
let scope = "https://www.googleapis.com/auth/drive.appdata";
let expiresIn = 3600;
let issued = 0;
let asked: URLSearchParams[] = [];

async function internet(request: { url: string; method: string; headers: { get(n: string): string | null }; text(): Promise<string> }) {
  const url = new URL(request.url);
  const json = (body: unknown, status = 200) => new MfResponse(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (url.href === CLAUDE || url.href === STRANGER) {
    return json({ client_id: url.href, client_name: "Claude <b>x</b>", redirect_uris: [BACK, "http://localhost/callback"], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" });
  }
  if (url.host === "oauth2.googleapis.com") {
    const form = new URLSearchParams(await request.text());
    asked.push(form);
    const name = (form.get("code") ?? form.get("refresh_token")!).split("-")[1];
    if (ended.has(name)) return json({ error: "invalid_grant" }, 400);
    return json({ access_token: `access-${name}-${++issued}`, expires_in: expiresIn, scope, ...(form.get("code") ? { refresh_token: `lasting-${name}` } : {}) });
  }
  if (url.host === "www.googleapis.com") {
    const name = /^Bearer access-(\w+)-/.exec(request.headers.get("Authorization") ?? "")?.[1];
    if (!name || ended.has(name)) return json({}, 401);
    if (url.pathname.startsWith("/upload/")) {
      drives[name] = JSON.parse(await request.text());
      return json({ id: `file-${name}` });
    }
    if (url.searchParams.get("alt") === "media") return json(drives[name]);
    return json({ files: drives[name] ? [{ id: `file-${name}` }] : [] });
  }
  throw new Error(`Unexpected request: ${url}`);
}

let mf: Miniflare;
before(async () => {
  const { outputFiles } = await build({
    entryPoints: ["server/index.ts"], bundle: true, write: false, format: "esm", target: "es2022", conditions: ["workerd", "worker", "browser"], external: ["cloudflare:*", "node:*"], logLevel: "error",
  });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: "2026-12-01", compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    kvNamespaces: ["OAUTH_KV"], durableObjects: { CONNECTION: { className: "Connection", useSQLite: true } },
    bindings: { GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "google-secret" },
    outboundService: internet as never,
  }));
  await mf.ready;
});
after(() => mf.dispose());
beforeEach(() => {
  drives = { ann: emptyParrot("apple"), bob: emptyParrot("banana") };
  [ended, asked, expiresIn, scope] = [new Set(), [], 3600, "https://www.googleapis.com/auth/drive.appdata"];
});

const get = (url: string, init: Record<string, unknown> = {}) => mf.dispatchFetch(url, { redirect: "manual", ...init } as never);
/** A browser: keeps cookies between pages. */
function browser() {
  const jar = new Map<string, string>();
  return async (url: string, form?: Record<string, string>) => {
    const res = await get(url, {
      method: form ? "POST" : "GET",
      headers: { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(form ? { "Content-Type": "application/x-www-form-urlencoded", Origin: HOME } : {}) },
      body: form && new URLSearchParams(form).toString(),
    });
    for (const c of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(c)!;
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
    return res;
  };
}
const verifier = randomBytes(40).toString("base64url");
const authorize = (client = CLAUDE, back = BACK) =>
  `${HOME}/authorize?${new URLSearchParams({
    client_id: client, redirect_uri: back, response_type: "code", scope: "parrot", state: "claude-state", resource: `${HOME}/mcp`,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  })}`;
const handleIn = (html: string) => /name="handle" value="([^"]+)"/.exec(html)![1];
const token = async (extra: Record<string, string>) => {
  const res = await get(`${HOME}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: CLAUDE, resource: `${HOME}/mcp`, ...extra }).toString() });
  return { status: res.status, body: (await res.json()) as { access_token: string; refresh_token: string; expires_in: number; error?: string } };
};
/** To Google's page: what the browser is sent there with. */
async function toGoogle(open: ReturnType<typeof browser>) {
  const page = await open(authorize());
  assert.equal(page.status, 200);
  const sent = await open(authorize(), { handle: handleIn(await page.text()), decision: "approve" });
  assert.equal(sent.status, 302);
  return new URL(sent.headers.get("Location")!);
}
async function connect(name: string) {
  const open = browser();
  const google = await toGoogle(open);
  const back = await open(`${HOME}/google/callback?${new URLSearchParams({ state: google.searchParams.get("state")!, code: `code-${name}` })}`);
  const code = new URL(back.headers.get("Location")!).searchParams.get("code")!;
  return (await token({ grant_type: "authorization_code", code, redirect_uri: BACK, code_verifier: verifier })).body;
}
const mcp = (pass: string | undefined, method: string, params: unknown = {}) =>
  get(`${HOME}/mcp`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(pass ? { Authorization: `Bearer ${pass}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
async function use(pass: string, name: string, args: Record<string, unknown> = {}) {
  const { result } = (await (await mcp(pass, "tools/call", { name, arguments: args })).json()) as { result: { isError?: boolean; content: { text: string }[] } };
  return result.isError ? { error: result.content[0].text } : { value: JSON.parse(result.content[0].text) };
}

test("without a pass nothing is answered, and Claude is told where to sign in", async () => {
  const res = await mcp(undefined, "tools/list");
  assert.equal(res.status, 401);
  const where = /resource_metadata="([^"]+)"/.exec(res.headers.get("WWW-Authenticate")!)![1];
  const resource = (await (await get(where)).json()) as { resource: string; authorization_servers: string[] };
  assert.deepEqual([resource.resource, resource.authorization_servers], [`${HOME}/mcp`, [HOME]]);
  const about = (await (await get(`${HOME}/.well-known/oauth-authorization-server`)).json()) as Record<string, unknown>;
  assert.equal(about.client_id_metadata_document_supported, true);
  assert.equal(about.registration_endpoint, undefined, "no open registration");
  assert.deepEqual(about.code_challenge_methods_supported, ["S256"]);
  assert.equal((await mcp("made:up:pass", "tools/list")).status, 401);
});

test("the whole way: consent, Google, Claude's pass, and the six tools", async () => {
  const pass = await connect("ann");
  assert.ok(pass.refresh_token);
  assert.ok(pass.expires_in <= 3600);
  const { result } = (await (await mcp(pass.access_token, "tools/list")).json()) as { result: { tools: { name: string }[] } };
  assert.equal(result.tools.length, 6);
  const { value } = await use(pass.access_token, "read_scratch_list");
  assert.equal(value.words[0].text, "apple");
  assert.match(value.words[0].jotted_down, /12:00/, "in Polish time");
  assert.equal(asked.length, 1, "Google's first access token was used");
});

test("two people never reach each other's words, also when they work at the same time", async () => {
  const [ann, bob] = [await connect("ann"), await connect("bob")];
  const add = (pass: string, word: string) => use(pass, "add_drafts", { drafts: [{ word, meaning: "m" }] });
  await Promise.all([1, 2, 3].flatMap((n) => [add(ann.access_token, `ann${n}`), add(bob.access_token, `bob${n}`)]));
  const words = (name: string) => Object.values(drives[name].scratch!).map((s) => s.text).sort();
  assert.deepEqual(words("ann"), ["ann1", "ann2", "ann3", "apple"]);
  assert.deepEqual(words("bob"), ["banana", "bob1", "bob2", "bob3"]);
  const lists = async (pass: string) => (await use(pass, "read_list")).value.lists.map((l: { name: string }) => l.name);
  assert.deepEqual([await lists(ann.access_token), await lists(bob.access_token)], [["apple"], ["banana"]]);
});

test("the pass is renewed with Google's, and ends when the person ends Google's", async () => {
  const first = await connect("ann");
  const next = await token({ grant_type: "refresh_token", refresh_token: first.refresh_token });
  assert.equal(next.status, 200);
  assert.equal(asked.at(-1)!.get("refresh_token"), "lasting-ann");
  assert.equal((await use(next.body.access_token, "read_list")).value.lists[0].name, "apple");
  ended.add("ann");
  assert.match((await use(next.body.access_token, "read_list")).error!, /connect it again/);
  const refused = await token({ grant_type: "refresh_token", refresh_token: next.body.refresh_token });
  assert.deepEqual([refused.status, refused.body.error], [400, "invalid_grant"]);
});

test("only Claude can ask, and the page shows who asks without running their text", async () => {
  assert.equal((await browser()(authorize(STRANGER))).status, 403);
  const page = await browser()(authorize());
  const html = await page.text();
  assert.ok(!html.includes("<b>x</b>"));
  assert.match(html, /<strong>claude\.ai<\/strong>/);
  assert.match(page.headers.get("Content-Security-Policy")!, /frame-ancestors 'none'/);
  assert.match(await (await browser()(authorize(CLAUDE, "http://localhost:4567/callback"))).text(), /program on your computer/);
  const elsewhere = await browser()(authorize(CLAUDE, "https://stranger.example/back"));
  assert.deepEqual([elsewhere.status, elsewhere.headers.get("Location")], [400, null]);
});

test("a sign-in works only in the browser that began it, and only once", async () => {
  const ann = browser();
  const page = await (await ann(authorize())).text();
  assert.equal((await browser()(authorize(), { handle: handleIn(page), decision: "approve" })).status, 400);
  const back = `${HOME}/google/callback?${new URLSearchParams({ state: (await toGoogle(ann)).searchParams.get("state")!, code: "code-ann" })}`;
  assert.equal((await browser()(back)).status, 400);
  assert.equal(asked.length, 0, "a stranger's browser never reaches Google with the code");
  assert.equal((await ann(back)).status, 302);
  assert.equal((await ann(back)).status, 400);
});

test("saying no, here or at Google, returns to Claude without a pass", async () => {
  const open = browser();
  const no = await open(authorize(), { handle: handleIn(await (await open(authorize())).text()), decision: "deny" });
  const state = (await toGoogle(open)).searchParams.get("state")!;
  const noThere = await open(`${HOME}/google/callback?${new URLSearchParams({ state, error: "access_denied" })}`);
  for (const res of [no, noThere]) {
    const to = new URL(res.headers.get("Location")!);
    assert.deepEqual([to.origin + to.pathname, to.searchParams.get("error"), to.searchParams.get("state"), to.searchParams.get("code")], [BACK, "access_denied", "claude-state", null]);
  }
  scope = "openid"; // the box for Drive left empty
  const unticked = await open(`${HOME}/google/callback?${new URLSearchParams({ state: (await toGoogle(open)).searchParams.get("state")!, code: "code-ann" })}`);
  assert.equal(unticked.status, 400);
  assert.match(await unticked.text(), /tick that permission/);
});

test("Google gets the secret only directly; the storage holds nothing readable", async () => {
  const google = await toGoogle(browser());
  assert.ok(!google.href.includes("secret"));
  assert.equal(google.searchParams.get("redirect_uri"), `${HOME}/google/callback`);
  assert.equal(google.searchParams.get("code_challenge_method"), "S256");
  const pass = await connect("ann");
  await use(pass.access_token, "read_list");
  const kv = await mf.getKVNamespace("OAUTH_KV");
  let all = "";
  for (const { name, metadata } of (await kv.list()).keys) all += `${name} ${JSON.stringify(metadata)} ${await kv.get(name)}\n`;
  assert.ok(all.includes("grant:"));
  for (const private_ of ["lasting-ann", "access-ann", "google-secret", "apple", pass.access_token, pass.refresh_token]) assert.ok(!all.includes(private_), private_);
});
