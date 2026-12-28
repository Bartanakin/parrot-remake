import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Store, Word } from "../src/shared/types.ts";
import { parrotServer, turns } from "./tools.ts";

/** A pretend Google Drive with one file. Signing in is tested with the server, in server/server.test.ts. */
let file: string | undefined;
let uploads = 0;
let expireOnce = false;
let refused = 0;
const realFetch = globalThis.fetch;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input);
  if (expireOnce) {
    expireOnce = false;
    return json({}, 401);
  }
  if (url.includes("/upload/")) {
    assert.equal(init.method, "PATCH", "never creates a second file");
    uploads++;
    file = String(init.body);
    return json({ id: "f" });
  }
  if (url.includes("alt=media")) return new Response(file);
  if (url.includes("spaces=appDataFolder")) return json({ files: file ? [{ id: "f" }] : [] });
  throw new Error(`Unexpected request: ${url}`);
}) as typeof fetch;

const word = (id: string, headword: string, extra: Partial<Word> = {}): Word => ({
  id, headword, definition: `meaning of ${headword}`, grammar: [], examples: [], polish: [], url: "", listId: "list-1", addedAt: "2026-01-01", updatedAt: "2026-01-01", reviews: [], ...extra,
});
const saved = () => JSON.parse(file!) as Store;

const client = new Client({ name: "test", version: "1" });
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  return { error: r.isError ? r.content[0].text : undefined, value: r.isError ? undefined : JSON.parse(r.content[0].text) };
};

before(async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await parrotServer({ token: async () => "a", refused: () => void refused++, inTurn: turns() }).connect(a);
  await client.connect(b);
});
after(async () => {
  await client.close();
  globalThis.fetch = realFetch;
});
beforeEach(() => {
  [uploads, expireOnce, refused] = [0, false, 0];
  const store: Store = {
    version: 1,
    updatedAt: "2026-01-01",
    lists: [{ id: "list-1", name: "Current", createdAt: "2026-01-01" }, { id: "list-2", name: "Old", createdAt: "2026-01-01" }],
    words: {
      A: word("A", "ruse"),
      B: word("B", "evade", { myPolish: "unikać", similar: [{ word: "dodge", formality: -0.1, attitude: 0, note: "mine" }] }),
      C: word("C", "nosy", { listId: "list-2", declined: ["polish"] }),
    },
    scratch: { S: { id: "S", text: "flop", addedAt: "2026-01-01" } },
  };
  file = JSON.stringify(store);
});

test("a new session is told to use the plugin's skills, by their real names", () => {
  const note = client.getInstructions()!;
  assert.ok(note.length < 2000, `${note.length} characters`);
  const skills = readdirSync("plugin/skills");
  assert.deepEqual([...note.matchAll(/^- (parrot-[a-z-]+):/gm)].map((m) => m[1]).sort(), skills.sort());
  const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
  const [market, plugin] = [read(".claude-plugin/marketplace.json"), read("plugin/.claude-plugin/plugin.json")];
  assert.ok(note.includes(`/plugin install ${plugin.name}@${market.name}`));
  assert.equal(market.plugins[0].name, plugin.name);
});

test("offers the six tools; only correcting the scratch list replaces anything", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["add_drafts", "correct_drafts", "fill_in", "find_words", "read_list", "read_scratch_list"]);
  assert.deepEqual(tools.filter((t) => !t.annotations?.readOnlyHint && t.annotations?.destructiveHint !== false).map((t) => t.name), ["correct_drafts"]);
});

test("drafts reach the scratch list; words you have are reported, not added", async () => {
  const drafts = [
    { word: "punch-up", meaning: "a fight", polish: "bójka", formality: -0.4, attitude: 0 },
    { word: "a ruse", meaning: "a trick" },
    { word: "flop", meaning: "a failure" },
  ];
  const { value } = await call("add_drafts", { drafts });
  assert.deepEqual(value.added, ["punch-up", "flop"]);
  assert.equal(value.already_in_parrot[0].word, "a ruse");
  const texts = Object.values(saved().scratch!).map((s) => [s.text, !!s.draft]);
  assert.deepEqual(texts, [["punch-up", true], ["flop", true]]); // the plain note became a draft
  assert.equal(Object.keys(saved().words).length, 3);

  const again = await call("add_drafts", { drafts });
  assert.deepEqual(again.value.already_waiting, ["punch-up", "flop"]);
  assert.equal(uploads, 1, "nothing new, so nothing uploaded");
});

test("a jotted note is read with clues, and gives way to the draft made from it", async () => {
  const store = saved();
  store.scratch = {
    N: { id: "N", text: "trifled with", note: "the uncle", addedAt: "2026-01-05T20:00:00.000Z" },
    M: { id: "M", text: "seep", addedAt: "2026-01-09T20:00:00.000Z" },
  };
  store.words.A.addedAt = "2026-01-05T19:50:00.000Z";
  store.words.A.myContext = "a farm in Idaho";
  file = JSON.stringify(store);
  const { value } = await call("read_scratch_list");
  assert.equal(value.to_prepare, 2);
  assert.deepEqual([value.words[0].id, value.words[0].note, value.words[0].added_around_then], ["N", "the uncle", [{ word: "ruse", minutes: -10, context: "a farm in Idaho" }]]);
  assert.match(value.words[0].jotted_down, /January 2026/);
  assert.deepEqual(value.words[1].added_around_then, []);

  await call("add_drafts", { drafts: [{ word: "trifle with someone", meaning: "to treat someone without respect", jotted: "N" }] });
  const left = Object.values(saved().scratch!);
  assert.deepEqual(left.map((s) => s.text).sort(), ["seep", "trifle with someone"]);
  const draft = left.find((s) => s.draft)!;
  assert.deepEqual([draft.note, draft.addedAt], ["the uncle", "2026-01-05T20:00:00.000Z"]);
  const again = (await call("read_scratch_list")).value;
  assert.deepEqual([again.to_prepare, again.already_prepared.map((s: { word: string }) => s.word)], [1, ["trifle with someone"]]);
});

test("a prepared word can be corrected; everything else stays", async () => {
  const added = await call("add_drafts", {
    drafts: [{ word: "sore", meaning: "a painful place", pos: "noun", polish: "rana", formality: 0, attitude: 0, context: "mine", unsure: "or the adjective?", jotted: "S" }],
  });
  const id = added.value.ids.sore;
  const { value } = await call("correct_drafts", { words: [{ id, meaning: "a small infected place", formality: 0.4, attitude: 0, clear: ["polish"] }, { id: "A", meaning: "x" }, { id: "nope", meaning: "x" }] });
  assert.deepEqual(value.not_changed, ["A", "nope"]);
  assert.deepEqual(saved().scratch![id].draft, { meaning: "a small infected place", pos: "noun", tone: { formality: 0.4, attitude: 0 }, context: "mine", placed: true });
  assert.equal(saved().words.A.definition, "meaning of ruse");
  await call("correct_drafts", { words: [{ id, meaning: " " }] });
  assert.equal(saved().scratch![id].draft?.meaning, "a small infected place", "a word needs a meaning");
});

test("also_known adds a word you have, but only once", async () => {
  const args = { drafts: [{ word: "ruse", meaning: "another meaning" }], also_known: true };
  assert.deepEqual((await call("add_drafts", args)).value.added, ["ruse"]);
  assert.deepEqual((await call("add_drafts", args)).value.already_waiting, ["ruse"]);
  assert.equal(Object.values(saved().scratch!).filter((s) => s.text === "ruse").length, 1);
});

test("changes sent together don't overwrite each other", async () => {
  await Promise.all(["one", "two", "three"].map((w) => call("add_drafts", { drafts: [{ word: w, meaning: "m" }] })));
  assert.equal(Object.values(saved().scratch!).filter((s) => s.draft).length, 3);
});

test("filling in never replaces your text or what you turned down", async () => {
  const { value } = await call("fill_in", {
    words: [
      { id: "A", polish: "podstęp", formality: 0.4, attitude: -0.4 },
      { id: "B", polish: "wymijać", similar: [{ word: "dodge", formality: 0, attitude: 0, note: "x" }, { word: "shirk", formality: 0.3, attitude: -0.4, note: "a duty" }, { word: "duck", formality: -0.4, attitude: 0, mine: true }, { word: "no note", formality: 0, attitude: 0 }] },
      { id: "C", polish: "wścibski" },
      { id: "nope", polish: "x" },
    ],
  });
  const { A, B, C } = saved().words;
  assert.equal(A.myPolish, "podstęp");
  assert.deepEqual(A.myTone, { formality: 0.4, attitude: -0.4 });
  assert.equal(B.myPolish, "unikać");
  assert.equal(B.declined, undefined, "not noted as turned down either");
  assert.deepEqual(B.similar!.map((s) => [s.word, s.note]), [["dodge", "mine"], ["shirk", "a duty"], ["duck", ""]]);
  assert.deepEqual(B.similar!.map((s) => !!s.mine), [false, false, true]);
  assert.equal(C.myPolish, undefined);
  assert.deepEqual(value.left_as_it_was, ["evade: polish", "nosy: polish"]);
  assert.deepEqual(value.unknown_ids, ["nope"]);
});

test("what the user turns down is remembered, and filled in only when they ask again", async () => {
  const { value } = await call("fill_in", { turned_down: [{ id: "A", fields: ["polish", "tone"] }, { id: "B", fields: ["polish"] }] });
  assert.deepEqual(value.will_not_be_suggested_again, ["ruse: polish", "ruse: tone"]); // B has its Polish already
  assert.deepEqual(saved().words.A.declined, ["polish", "tone"]);
  const words = [{ id: "A", polish: "podstęp" }];
  assert.deepEqual((await call("fill_in", { words })).value.left_as_it_was, ["ruse: polish"]);
  assert.deepEqual((await call("fill_in", { words, asked_again: true })).value.saved, ["ruse: polish"]);
  assert.equal(saved().words.A.myPolish, "podstęp");
  assert.deepEqual(saved().words.A.declined, ["tone"]);
});

test("reads lists and finds words without saving anything", async () => {
  const lists = (await call("read_list")).value;
  assert.deepEqual(lists.lists[0], { id: "list-1", name: "Current", words: 2, to_fill_in: 2 });
  const list = (await call("read_list", { list: "current" })).value;
  assert.deepEqual(list.words.map((w: { id: string }) => w.id), ["A", "B"]);
  assert.match((await call("read_list", { list: "Curent" })).error!, /Current \(list-1\)/);
  const found = (await call("find_words", { words: ["ruse", "flop", "zebra"] })).value;
  assert.deepEqual(found.map((f: { saved: []; waiting: [] }) => [f.saved.length, f.waiting.length]), [[1, 0], [0, 1], [0, 0]]);
  assert.equal(uploads, 0);
});

test("an account without Parrot words is refused, not given a new file", async () => {
  file = undefined;
  assert.match((await call("add_drafts", { drafts: [{ word: "w", meaning: "m" }] })).error!, /nothing was read or changed/);
  assert.equal(uploads, 0);
});

test("when Google refuses the access, new access is asked for once and the work goes on", async () => {
  expireOnce = true;
  assert.equal((await call("read_list")).error, undefined);
  assert.equal(refused, 1);
});
