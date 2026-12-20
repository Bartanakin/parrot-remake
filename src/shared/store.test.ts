import { test } from "node:test";
import assert from "node:assert/strict";
import { activeWords, applyOps, emptyStore, learntWords, wordsInList } from "./store.ts";
import type { Op, WordDraft } from "./types.ts";

const draft = (id: string): WordDraft => ({
  id,
  headword: id,
  definition: "d",
  grammar: [],
  examples: [],
  polish: [],
  url: "https://dictionary.cambridge.org/dictionary/english/" + id,
});
const add = (id: string, at = "2026-01-01T00:00:00Z", listName?: string): Op => ({ type: "addWord", at, word: draft(id), listName });

test("a list holds at most 200 words, then a new list starts", () => {
  const store = emptyStore();
  applyOps(store, Array.from({ length: 201 }, (_, i) => add("w" + i)));
  assert.equal(store.lists.length, 2);
  assert.equal(wordsInList(store, store.lists[0].id).length, 200);
  assert.equal(store.lists[1].name, "List 2");
});

test("known words move to the learnt pile and can come back", () => {
  const store = emptyStore();
  applyOps(store, [add("a"), add("b"), { type: "review", at: "2026-01-02T00:00:00Z", wordId: "a", result: "known" }]);
  assert.deepEqual(activeWords(store).map((w) => w.id), ["b"]);
  assert.deepEqual(learntWords(store).map((w) => w.id), ["a"]);
  applyOps(store, [{ type: "unlearn", at: "2026-01-03T00:00:00Z", wordId: "a" }]);
  assert.equal(activeWords(store).length, 2);
});

test("replaying the same operations twice changes nothing", () => {
  const ops: Op[] = [add("a"), { type: "review", at: "2026-01-02T00:00:00Z", wordId: "a", result: "notyet" }];
  const once = applyOps(emptyStore(), ops);
  const twice = applyOps(applyOps(emptyStore(), ops), ops);
  assert.deepEqual(twice, once);
});

test("imported words keep their Cambridge list name", () => {
  const store = applyOps(emptyStore(), [add("a", undefined, "Work words"), add("b")]);
  assert.equal(store.lists[0].name, "Work words");
  assert.equal(store.words.b.listId, store.lists[0].id);
});

test("deleting a list removes it and its words; new words go to the remaining list", () => {
  const store = applyOps(emptyStore(), [add("a", undefined, "Logout successful"), add("b", undefined, "Work")]);
  const doomed = store.lists[0].id;
  applyOps(store, [{ type: "deleteList", at: "2026-01-02T00:00:00Z", listId: doomed }]);
  assert.deepEqual(store.lists.map((l) => l.name), ["Work"]);
  assert.deepEqual(Object.keys(store.words), ["b"]);
  applyOps(store, [add("c", "2026-01-03T00:00:00Z")]);
  assert.equal(store.words.c.listId, store.lists.find((l) => l.name === "Work")!.id);
});

test("your own hint can be set, changed and cleared", () => {
  const store = applyOps(emptyStore(), [add("run")]);
  applyOps(store, [{ type: "setHint", at: "2026-01-02T00:00:00Z", wordId: "run", text: " managing a business " }]);
  assert.equal(store.words.run.myHint, "managing a business");
  applyOps(store, [{ type: "setHint", at: "2026-01-03T00:00:00Z", wordId: "run", text: "" }]);
  assert.equal(store.words.run.myHint, undefined);
});

test("a word can be saved into a chosen list and moved to another", () => {
  const store = applyOps(emptyStore(), [add("a", undefined, "Work"), add("b", undefined, "Travel")]);
  const [work, travel] = store.lists;
  applyOps(store, [{ type: "addWord", at: "2026-01-02T00:00:00Z", word: draft("c"), listId: work.id }]);
  assert.equal(store.words.c.listId, work.id);
  applyOps(store, [{ type: "moveWord", at: "2026-01-03T00:00:00Z", wordId: "c", listId: travel.id }]);
  assert.equal(store.words.c.listId, travel.id);
  applyOps(store, [{ type: "moveWord", at: "2026-01-04T00:00:00Z", wordId: "c", listId: "gone" }]);
  assert.equal(store.words.c.listId, travel.id);
});

test("a saved word can be moved into a brand-new list", () => {
  const store = applyOps(emptyStore(), [add("a", undefined, "Work")]);
  applyOps(store, [{ type: "moveWord", at: "2026-01-02T00:00:00Z", wordId: "a", listName: "Idioms" }]);
  assert.equal(store.lists.find((l) => l.id === store.words.a.listId)?.name, "Idioms");
});

test("scratch words can be added and removed, and saving the word ticks it off", () => {
  const store = emptyStore();
  const at = "2026-01-01T00:00:00Z";
  applyOps(store, [
    { type: "addScratch", at, item: { id: "s1", text: " Run ", addedAt: at } },
    { type: "addScratch", at, item: { id: "s2", text: "take after", note: "heard at work", addedAt: at } },
    { type: "addScratch", at, item: { id: "s3", text: "gist", addedAt: at } },
    { type: "removeScratch", at, id: "s3" },
  ]);
  assert.deepEqual(Object.keys(store.scratch!).sort(), ["s1", "s2"]);
  assert.equal(store.scratch!.s1.text, "Run");
  applyOps(store, [add("run")]);
  assert.deepEqual(Object.keys(store.scratch!), ["s2"]);
  // Replaying is safe.
  applyOps(store, [{ type: "removeScratch", at, id: "s3" }]);
  assert.deepEqual(Object.keys(store.scratch!), ["s2"]);
});

test("your own context and photos are kept per word, and survive a refresh from Cambridge", () => {
  const at = "2026-01-02T00:00:00Z";
  const store = applyOps(emptyStore(), [add("run")]);
  applyOps(store, [
    { type: "setContext", at, wordId: "run", text: " my boss said it in a meeting " },
    { type: "addPhoto", at, wordId: "run", photo: { id: "p1", addedAt: at } },
    { type: "addPhoto", at, wordId: "run", photo: { id: "p1", addedAt: at } },
    { type: "addPhoto", at, wordId: "run", photo: { id: "p2", addedAt: at } },
  ]);
  assert.equal(store.words.run.myContext, "my boss said it in a meeting");
  assert.deepEqual(store.words.run.photos!.map((p) => p.id), ["p1", "p2"]);
  applyOps(store, [add("run", "2026-01-03T00:00:00Z")]); // saved again from Cambridge
  assert.equal(store.words.run.photos!.length, 2);
  applyOps(store, [
    { type: "removePhoto", at, wordId: "run", photoId: "p1" },
    { type: "removePhoto", at, wordId: "run", photoId: "p2" },
    { type: "setContext", at, wordId: "run", text: "" },
  ]);
  assert.equal(store.words.run.photos, undefined);
  assert.equal(store.words.run.myContext, undefined);
});
