import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptedOps, exportForAi, hasGaps, isSkipped, readAnswer } from "./aifill.ts";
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

test("the export has the words and what is filled in, but not your private notes", () => {
  const store = fresh();
  const text = exportForAi(Object.values(store.words));
  const rows = JSON.parse(text.slice(text.indexOf("Words (2):") + 10));
  assert.deepEqual(rows.map((r: { id: string }) => r.id), ["nosy", "bank"]);
  assert.deepEqual(rows[1].current, { polish: "brzeg" });
  assert.deepEqual(rows[0].cambridge_labels, ["disapproving"]);
  assert.equal(rows[0].examples.length, 2);
  assert.ok(!text.includes("private note"));
});

test("suggestions fill gaps by default and never replace your text unasked", () => {
  const store = fresh();
  const answer = 'Sure [here you go]:\n```json\n[{"id":"nosy","polish":" wścibski, ciekawski ","hint":"character","formality":-0.3,"attitude":-0.4},{"id":"bank","polish":"bank","hint":"","formality":"x"},{"id":"made-up","polish":"?"}]\n```\nAnything else?';
  const { suggestions, unknown } = readAnswer(store, "list-1", answer);
  assert.equal(unknown, 1);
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
  assert.deepEqual(readAnswer(store, "list-1", answer).suggestions.map((s) => s.wordId), ["bank"]);
});

test("a wrapped answer works; a cut-off or unrelated one is refused", () => {
  const store = fresh();
  assert.equal(readAnswer(store, "list-1", '{"words":[{"id":"nosy","polish":"wścibski"}]}').suggestions.length, 1);
  assert.equal(readAnswer(store, "list-1", '{"id":"nosy","polish":"wścibski"}').suggestions.length, 1);
  assert.equal(readAnswer(store, "list-1", '{"id":"nosy","polish":"wścibski","similar":[]}').suggestions.length, 1);
  assert.throws(() => readAnswer(store, "list-1", '[{"id":"nosy","polish":"wści'), /cut off/);
  assert.throws(() => readAnswer(store, "list-1", "I can't help with that."), /JSON/);
  assert.deepEqual(readAnswer(store, "other-list", '[{"id":"nosy","polish":"x"}]'), { suggestions: [], unknown: 1 });
});

test("similar words are read one by one, incomplete ones are dropped, and saving keeps earlier ones", () => {
  const store = fresh();
  const good = (word: string) => ({ word, note: `about ${word}`, formality: -0.4, attitude: -0.4 });
  const similar = [good("prying"), good("Prying"), good("nosy"), { ...good("no note"), note: "" }, { ...good("no place"), attitude: undefined }, "text", good("snoopy")];
  const read = () => readAnswer(store, "list-1", JSON.stringify([{ id: "nosy", similar }])).suggestions;
  const first = read();
  assert.deepEqual(first.map((s) => [s.field, s.similar?.word]), [["similar", "prying"], ["similar", "snoopy"]]);
  first[1].accepted = false;
  applyOps(store, acceptedOps(store, first, at));
  assert.deepEqual(store.words.nosy.similar?.map((s) => s.word), ["prying"]);
  const second = read();
  assert.deepEqual(second.map((s) => s.similar?.word), ["snoopy"]);
  applyOps(store, acceptedOps(store, second, at));
  assert.deepEqual(store.words.nosy.similar?.map((s) => s.word), ["prying", "snoopy"]);
  // Saving the word again from Cambridge keeps them, and the next export names them.
  applyOps(store, [{ type: "addWord", at, word: draft("nosy") }]);
  assert.equal(store.words.nosy.similar?.length, 2);
  assert.match(exportForAi([store.words.nosy]), /"similar":\["prying","snoopy"\]/);
});

test("a suggestion you untick is remembered, so the word isn't sent again", () => {
  const store = fresh();
  const rows = (askAgain = false) => {
    const text = exportForAi([store.words.nosy], askAgain);
    return JSON.parse(text.slice(text.indexOf("Words (1):") + 10));
  };
  const read = (row: object) => readAnswer(store, "list-1", JSON.stringify([{ id: "nosy", ...row }])).suggestions;
  const [polish] = read({ polish: "ciekawski" });
  polish.accepted = false;
  applyOps(store, acceptedOps(store, [polish], at));
  assert.equal(store.words.nosy.myPolish, undefined);
  assert.equal(hasGaps(store.words.nosy), true); // the tone is still missing...
  assert.deepEqual(rows()[0].skip, ["polish"]); // ...but the Polish isn't asked for
  assert.equal(rows(true)[0].skip, undefined);
  assert.equal(read({ polish: "ciekawski" })[0].accepted, false);

  applyOps(store, acceptedOps(store, read({ formality: -0.3, attitude: -0.4 }), at));
  assert.equal(hasGaps(store.words.nosy), false);
  assert.equal(isSkipped(store.words.nosy), true);
  // Saving it again from Cambridge doesn't bring it back; your own Polish, later removed, does.
  applyOps(store, [{ type: "addWord", at, word: draft("nosy") }]);
  assert.equal(hasGaps(store.words.nosy), false);
  applyOps(store, [{ type: "setPolish", at, wordId: "nosy", text: "wścibski" }, { type: "setPolish", at, wordId: "nosy", text: "" }]);
  assert.equal(hasGaps(store.words.nosy), true);

  // Turning down a replacement of your own text leaves nothing to remember.
  const other = readAnswer(store, "list-1", '[{"id":"bank","polish":"bank"}]').suggestions;
  assert.deepEqual(acceptedOps(store, other, at), []);
});
