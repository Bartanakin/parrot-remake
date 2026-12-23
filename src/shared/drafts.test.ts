import assert from "node:assert/strict";
import { test } from "node:test";
import { draftOps, draftSuggestions, draftTone, editRow, handMadeOps, isHandMade, isOwnCard, joinContext, ownCardOps, pairOps, readDrafts, sameEntry, withSuggestions } from "./drafts.ts";
import { applyOps, emptyStore } from "./store.ts";
import type { Op, WordDraft } from "./types.ts";

const at = "2026-12-23T10:00:00Z";
const word = (id: string, headword: string): WordDraft => ({ id, headword, definition: "d", grammar: [], examples: [], polish: [], url: "u" });
const slip = {
  word: "give someone the slip", lookup: ["give the slip", "slip", ""], pos: "idiom", meaning: "to escape from someone", polish: "wymknąć się komuś",
  formality: -0.3, attitude: 0, similar: [{ word: "evade", formality: 0.7, attitude: 0, note: "formal" }], context: "Pip escapes in the market.", unsure: "heard as “sleep”",
};
let n = 0;
const newId = () => `s${++n}`;

test("names match across placeholders, but different words don't", () => {
  assert.ok(sameEntry("trifle with", "trifle with someone/something"));
  assert.ok(sameEntry("give him the slip", "give someone the slip"));
  assert.ok(sameEntry("a storm in a teacup", "storm in a teacup"));
  assert.ok(!sameEntry("slip", "give the slip"));
  assert.ok(!sameEntry("it", "someone"));
});

test("drafts wait on the scratch list, and saving the word unpaired doesn't lose them", () => {
  const store = applyOps(emptyStore(), [
    { type: "addWord", at, word: word("w1", "trifle with someone/something") },
    { type: "addScratch", at, item: { id: "plain", text: "Give someone the slip", note: "chapter 2", addedAt: at } },
  ] as Op[]);
  const answer = `Here:\n${JSON.stringify([slip, slip, { word: "trifle with", meaning: "to treat badly" }, { word: "no meaning" }])}`;
  const { rows, skipped } = readDrafts(store, answer);
  assert.equal(skipped, 2);
  assert.deepEqual(rows.map((r) => [r.text, r.accepted, r.known.length]), [["give someone the slip", true, 0], ["trifle with", false, 1]]);
  assert.deepEqual(rows[0].draft.lookup, ["give the slip", "slip"]);
  applyOps(store, draftOps(store, rows, at, newId));
  const [item] = Object.values(store.scratch!);
  assert.equal(Object.keys(store.scratch!).length, 1);
  assert.equal(item.note, "chapter 2");
  assert.equal(item.draft?.polish, "wymknąć się komuś");
  assert.equal(readDrafts(store, answer).rows[0].accepted, false); // the same file again adds nothing
  applyOps(store, [{ type: "addWord", at, word: word("w2", "give someone the slip") }]);
  assert.ok(store.scratch![item.id]);
  applyOps(store, pairOps(item, "w2", [{ word: "dodge", note: "", formality: 0, attitude: 0, mine: true }], at));
  assert.equal(store.scratch![item.id], undefined);
  assert.deepEqual(store.words.w2.similar?.map((s) => s.word), ["dodge", "evade"]);
});

test("a phrase Cambridge doesn't have becomes a card from the draft, once", () => {
  const store = emptyStore();
  applyOps(store, draftOps(store, readDrafts(store, JSON.stringify(slip)).rows, at, () => "x"));
  const ops = ownCardOps(store.scratch!.x, at);
  applyOps(applyOps(store, ops), ops);
  assert.deepEqual(Object.keys(store.words), ["own-x"]);
  const w = store.words["own-x"];
  assert.deepEqual([w.definition, w.myPolish, w.myContext, w.myTone?.formality, w.similar?.length], ["to escape from someone", "wymknąć się komuś", "Pip escapes in the market.", -0.3, 1]);
  assert.deepEqual(store.scratch, {});
});

test("suggestions go back into the drafts as you left them", () => {
  const store = emptyStore();
  const { rows } = readDrafts(store, JSON.stringify([slip, { word: "purlin", meaning: "a roof beam" }]));
  const s = draftSuggestions(rows);
  assert.deepEqual(withSuggestions(rows, s).map((r) => r.draft), rows.map((r) => r.draft)); // untouched: nothing changes
  s.find((x) => x.similar)!.accepted = false;
  s.push({ wordId: "draft-1", field: "similar", text: "", similar: { word: "beam", note: "", formality: 0, attitude: 0, mine: true }, accepted: true });
  s.find((x) => x.wordId === "draft-1" && x.field === "tone")!.tone = { formality: 0.8, attitude: 0 };
  s[0].accepted = false;
  const [a, b] = withSuggestions(rows, s).map((r) => r.draft);
  assert.deepEqual([a.polish, a.similar, a.placed, a.context], [undefined, undefined, undefined, slip.context]);
  assert.deepEqual([b.similar?.[0].word, b.tone?.formality, b.placed], ["beam", 0.8, true]);
});

test("a draft on the scratch list is corrected in place, and not brought back once it's gone", () => {
  const store = emptyStore();
  applyOps(store, draftOps(store, readDrafts(store, JSON.stringify(slip)).rows, at, () => "x"));
  const row = editRow(store, store.scratch!.x);
  row.draft.context = "changed";
  assert.equal(store.scratch!.x.draft?.context, slip.context);
  applyOps(store, draftOps(store, [row], at, newId));
  assert.deepEqual(Object.keys(store.scratch!), ["x"]);
  assert.equal(store.scratch!.x.draft?.context, "changed");
  applyOps(store, [{ type: "removeScratch", at, id: "x" }]);
  assert.deepEqual(draftOps(store, [row], at, newId), []);
});

test("lists and words can be made by hand, and replaying changes nothing", () => {
  const store = emptyStore();
  const ops: Op[] = [
    { type: "addList", at, listId: "list-a", name: "Travel" },
    { type: "addList", at, listId: "list-b", name: "Food" },
    ...handMadeOps({ word: " boarding  pass ", meaning: "", polish: "karta pokładowa" }, "list-a", at, "1"),
  ];
  applyOps(applyOps(store, ops), ops);
  assert.deepEqual(store.lists.map((l) => l.name), ["Travel", "Food"]);
  const [w, ...rest] = Object.values(store.words);
  assert.equal(rest.length, 0);
  assert.deepEqual([w.headword, w.myPolish, w.listId], ["boarding pass", "karta pokładowa", "list-a"]);
  assert.ok(isOwnCard(w) && isHandMade(w) && !isHandMade({ id: "own-x" }));
  assert.deepEqual(handMadeOps({ word: "pass", meaning: " ", polish: "" }, "list-a", at, "2"), []);
});

test("your own values win over the draft's", () => {
  const draft = { meaning: "m", tone: { formality: -0.3, attitude: 0.1 } };
  assert.equal(draftTone(draft, { myTone: { formality: 0.5, attitude: 0 } }).formality, 0.5);
  assert.equal(draftTone(draft, {}).formality, -0.3);
  assert.ok(draftTone(draft, { labels: ["formal"] }).formality! > 0.6);
  assert.equal(draftTone({ ...draft, placed: true }, { labels: ["formal"] }).formality, -0.3);
  assert.equal(joinContext("at work", "in a book"), "at work\n\nin a book");
  assert.equal(joinContext("in a book", "in a book"), "in a book");
  assert.equal(joinContext(undefined, undefined), "");
});
