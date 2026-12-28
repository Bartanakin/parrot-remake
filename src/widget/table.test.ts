import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bundle } from "../../scripts/build-widget.mjs";
import { type Choice, choicesText, type Draft, editedItem, type Suggested } from "./choices.ts";

const evade = { word: "evade", formality: 0.8, attitude: 0, note: "formal" };
const words: Suggested[] = [
  { word: "loopy", meaning: "silly", polish: "stuknięty", formality: -0.4, attitude: -0.4, similar: [evade] },
  { word: "seep", meaning: "leak", polish: "przesączać się", formality: 0.4, attitude: 0 },
];
const asSuggested = (): Choice[] =>
  words.map((w) => ({ polish: w.polish, polishOn: true, tone: { formality: w.formality!, attitude: w.attitude! }, toneOn: true, similar: (w.similar ?? []).map((s) => ({ ...s, on: true })) }));

test("the message has only what you changed", () => {
  const c = asSuggested();
  assert.equal(choicesText("Old", words, c), "Save the suggestions for Old to Parrot as they are.");
  c[0].polishOn = false;
  c[0].tone = { formality: 0.65, attitude: -0.4 };
  c[0].similar[0].on = false;
  c[0].similar.push({ word: "nuts", formality: -0.5, attitude: -0.3, note: "", mine: true, on: true });
  assert.equal(
    choicesText("Old", words, c),
    "Save the suggestions for Old to Parrot, with these changes:\n1. loopy: no Polish; tone: Formal · Disapproving (0.65, -0.4); without similar: evade; my similar word: nuts, Informal · Disapproving (-0.5, -0.3)",
  );
});

test("for new words, the message also says which to leave out and what you corrected", () => {
  const drafts: Draft[] = [
    { word: "slip", meaning: "a mistake", context: "He ran." },
    { word: "ruse", meaning: "a trick", known: "a trick" },
    { word: "flop", meaning: "a failure" },
  ];
  const start = (): Choice[] => drafts.map((w) => ({ polishOn: false, toneOn: false, similar: [], draft: { on: !w.known, word: w.word, meaning: w.meaning, context: w.context ?? "", comment: "" } }));
  const c = start();
  assert.equal(choicesText("my film", drafts, c), "Add the words from my film to my Parrot scratch list as they are.");
  Object.assign(c[0].draft!, { word: "give someone the slip", meaning: "to escape", context: "" });
  c[1].draft!.on = true;
  Object.assign(c[2].draft!, { on: false, word: "ignored" });
  assert.equal(
    choicesText("my film", drafts, c),
    "Add the words from my film to my Parrot scratch list, with these changes:\n1. slip: word: give someone the slip; meaning: to escape; no context\n2. ruse: add it, it's another meaning\n3. flop: leave it out",
  );
  c[2].draft!.on = true;
  c[1].draft!.on = false;
  assert.equal(choicesText("my notes", drafts, c, true).split("\n")[0], "Correct the words from my notes on my Parrot scratch list:");
  const same = [{ ...drafts[2], on: true }];
  assert.equal(choicesText("my notes", same, [start()[2]], true), "The words from my notes are fine as they are. Keep them on my Parrot scratch list.");
  c[2].draft!.on = false;
  c[1].draft!.on = true;
  c[2].draft!.comment = "I meant the verb";
  assert.equal(
    choicesText("my film", drafts, c),
    "Don't add anything to Parrot yet. Correct the words from my film using my comments, then show me the table again:\n1. slip: word: give someone the slip; meaning: to escape; no context\n2. ruse: add it, it's another meaning\n3. flop: leave it out; comment: I meant the verb",
  );
});

test("a table shown again starts from what you chose, and reports only new changes", () => {
  const mine = { word: "trick", formality: 0, attitude: 0, note: "", mine: true };
  const again: Draft[] = [
    { word: "ruse", meaning: "a trick", known: "a trick", on: true, similar: [mine] },
    { word: "flop", meaning: "a failure", on: false },
  ];
  const c = again.map((w): Choice => ({ polishOn: false, toneOn: false, similar: (w.similar ?? []).map((s) => ({ ...s, on: true })), draft: { on: w.on!, word: w.word, meaning: w.meaning, context: "", comment: "" } }));
  assert.equal(choicesText("my film", again, c), "Add the words from my film to my Parrot scratch list as they are.");
  c[0].similar[0].on = false;
  c[1].draft!.on = true;
  assert.equal(choicesText("my film", again, c), "Add the words from my film to my Parrot scratch list, with these changes:\n1. ruse: without similar: trick\n2. flop: add it");
});

test("a similar word you corrected is reported, also under a new name", () => {
  const c = asSuggested();
  c[0].similar[0] = { ...evade, formality: 0.4, mine: true, on: true };
  assert.match(choicesText("Old", words, c), /1\. loopy: my similar word: evade, Standard/);
  c[0].similar[0].word = "dodge";
  assert.match(choicesText("Old", words, c), /1\. loopy: without similar: evade; my similar word: dodge/);
});

test("Parrot's Edit screen: an untouched draft stays the same, and corrections are kept", () => {
  const at = "2026-12-24";
  const item = { id: "x", text: "slip", note: "ch. 2", addedAt: at, draft: { meaning: "a mistake", pos: "noun", polish: "wpadka", tone: { formality: -0.3, attitude: 0 }, similar: [evade], context: "He ran.", unsure: "or to fall?", lookup: ["slip up"] } };
  const start = (): Choice => ({ polish: "wpadka", polishOn: true, tone: { formality: -0.3, attitude: 0 }, toneOn: true, similar: [{ ...evade, on: true }], draft: { on: true, word: "slip", meaning: "a mistake", context: "He ran.", comment: "", note: "ch. 2", pos: "noun" } });
  assert.deepEqual(editedItem(item, start()), item);

  const c = start();
  Object.assign(c.draft!, { meaning: "to fall", pos: "verb", note: "" });
  c.polishOn = false;
  c.tone = { formality: 0, attitude: 0 };
  c.similar[0].on = false;
  assert.deepEqual(editedItem(item, c), { id: "x", text: "slip", addedAt: at, draft: { meaning: "to fall", pos: "verb", tone: { formality: 0, attitude: 0 }, placed: true, context: "He ran.", lookup: ["slip up"] } });
});

test("Parrot's Edit screen: a note stays a note until it has a meaning", () => {
  const item = { id: "p", text: "bulish", addedAt: "2026-12-24" };
  const c: Choice = { polishOn: false, toneOn: false, similar: [], draft: { on: true, word: "bullish", meaning: "", context: "", comment: "", note: "a politician" } };
  assert.deepEqual(editedItem(item, c), { ...item, text: "bullish", note: "a politician" });
  c.draft!.meaning = "very confident";
  assert.deepEqual(editedItem(item, c).draft, { meaning: "very confident" });
});

test("the plugin's table.js is up to date (npm run build:widget)", async () => {
  const { outputFiles } = await bundle(false);
  assert.ok(outputFiles![0].text === readFileSync("plugin/panel/table.js", "utf8").replaceAll("\r\n", "\n"), "run npm run build:widget");
});
