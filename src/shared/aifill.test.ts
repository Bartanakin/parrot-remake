import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptedOps, exportRows, hasGaps, readAnswer } from "./aifill.ts";
import { applyOps, emptyStore } from "./store.ts";
import type { Op, WordDraft } from "./types.ts";

const at = "2026-12-23T10:00:00Z";
const draft = (id: string, labels: string[] = []): WordDraft => ({
  id, headword: id, definition: `meaning of ${id}`, grammar: [], examples: ["one", "two", "three"], polish: [], url: "u", labels,
});
const fresh = () =>
  applyOps(emptyStore(), [
    { type: "addWord", at, word: draft("nosy", ["disapproving"]) },
    { type: "addWord", at, word: draft("bank") },
    { type: "setPolish", at, wordId: "bank", text: "brzeg" },
    { type: "setContext", at, wordId: "bank", text: "my private note" },
  ] as Op[]);

test("the AI gets the words and what is filled in, but not your private notes", () => {
  const rows = exportRows(Object.values(fresh().words));
  assert.deepEqual(rows.map((r) => r.id), ["nosy", "bank"]);
  assert.deepEqual(rows[1].current, { polish: "brzeg" });
  assert.deepEqual(rows[0].cambridge_labels, ["disapproving"]);
  assert.equal(rows[0].examples?.length, 2);
  assert.ok(!JSON.stringify(rows).includes("private note"));
});

test("suggestions fill gaps by default and never replace your text unasked", () => {
  const store = fresh();
  const answer = [
    { id: "nosy", polish: " wścibski, ciekawski ", hint: "character", formality: -0.3, attitude: -0.4 },
    { id: "bank", polish: "bank", hint: "", formality: "x" },
    { id: "made-up", polish: "?" },
    "text",
  ];
  const suggestions = readAnswer(store, answer);
  assert.deepEqual(suggestions.map((s) => [s.wordId, s.field, s.accepted]), [
    ["nosy", "polish", true],
    ["nosy", "tone", true],
    ["bank", "polish", false],
  ]);
  applyOps(store, acceptedOps(store, suggestions, at));
  assert.equal(store.words.nosy.myPolish, "wścibski"); // one translation, though the AI gave two
  assert.equal(store.words.nosy.myHint, undefined); // a hint from the AI is ignored
  assert.deepEqual(store.words.nosy.myTone, { formality: -0.3, attitude: -0.4 });
  assert.equal(store.words.bank.myPolish, "brzeg");
  assert.equal(hasGaps(store.words.nosy), false);
  assert.equal(hasGaps(store.words.bank), true);
  // The same answer again has nothing new for the word that is now filled in.
  assert.deepEqual(readAnswer(store, answer).map((s) => s.wordId), ["bank"]);
});

test("similar words are read one by one, incomplete ones are dropped, and saving keeps earlier ones", () => {
  const store = fresh();
  const good = (word: string) => ({ word, note: `about ${word}`, formality: -0.4, attitude: -0.4 });
  const similar = [good("prying"), good("Prying"), good("nosy"), { ...good("no note"), note: "" }, { ...good("no place"), attitude: undefined }, "text", good("snoopy")];
  const read = () => readAnswer(store, [{ id: "nosy", similar }]);
  const first = read();
  assert.deepEqual(first.map((s) => [s.field, s.similar?.word]), [["similar", "prying"], ["similar", "snoopy"]]);
  first[1].accepted = false;
  applyOps(store, acceptedOps(store, first, at));
  assert.deepEqual(store.words.nosy.similar?.map((s) => s.word), ["prying"]);
  const second = read();
  assert.deepEqual(second.map((s) => s.similar?.word), ["snoopy"]);
  applyOps(store, acceptedOps(store, second, at));
  assert.deepEqual(store.words.nosy.similar?.map((s) => s.word), ["prying", "snoopy"]);
  // Saving the word again from Cambridge keeps them, and the AI is told about them.
  applyOps(store, [{ type: "addWord", at, word: draft("nosy") }]);
  assert.equal(store.words.nosy.similar?.length, 2);
  assert.deepEqual(exportRows([store.words.nosy])[0].current?.similar, ["prying", "snoopy"]);
});

test("a field you turned down isn't asked for or filled in again, until you ask", () => {
  const store = fresh();
  const read = (row: object, again = false) => readAnswer(store, [{ id: "nosy", ...row }], again);
  applyOps(store, [{ type: "declineAi", at, wordId: "nosy", fields: ["polish"] }]);
  assert.equal(hasGaps(store.words.nosy), true); // the tone is still missing...
  assert.deepEqual(exportRows([store.words.nosy])[0].skip, ["polish"]); // ...but the Polish isn't asked for
  assert.equal(read({ polish: "ciekawski" })[0].accepted, false);
  assert.equal(read({ polish: "ciekawski" }, true)[0].accepted, true);

  applyOps(store, acceptedOps(store, read({ polish: "ciekawski", formality: -0.3, attitude: -0.4 }), at));
  assert.equal(store.words.nosy.myPolish, undefined);
  assert.equal(hasGaps(store.words.nosy), false);
  // Saving it again from Cambridge doesn't bring it back; your own Polish, later removed, does.
  applyOps(store, [{ type: "addWord", at, word: draft("nosy") }]);
  assert.equal(hasGaps(store.words.nosy), false);
  applyOps(store, [{ type: "setPolish", at, wordId: "nosy", text: "wścibski" }, { type: "setPolish", at, wordId: "nosy", text: "" }]);
  assert.equal(hasGaps(store.words.nosy), true);
  // Your own text stays, also when you ask again.
  assert.equal(readAnswer(store, [{ id: "bank", polish: "bank" }], true)[0].accepted, false);
});
