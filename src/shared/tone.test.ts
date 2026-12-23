import assert from "node:assert/strict";
import { test } from "node:test";
import { DOMParser } from "linkedom";
import { readAllSenses } from "./cambridge.ts";
import { applyOps, emptyStore } from "./store.ts";
import { levelCentre, levelOf, toneColour, toneFromLabels, toneOf, toneText } from "./tone.ts";
import type { WordDraft } from "./types.ts";

const at = "2026-12-23T10:00:00Z";
const draft = (labels?: string[]): WordDraft => ({
  id: "w", headword: "nosy", definition: "d", grammar: [], examples: [], polish: [], url: "u", labels,
});

test("Cambridge labels place a word; unlabelled scales stay unknown", () => {
  assert.deepEqual(toneFromLabels(["informal", "disapproving"]), { formality: -0.4, attitude: -0.4 });
  assert.deepEqual(toneFromLabels(["formal"]), { formality: 0.8 });
  assert.deepEqual(toneFromLabels(["approving"]), { attitude: 0.4 });
  assert.deepEqual(toneFromLabels(["specialized (medical)"]), { formality: 0.8 });
  assert.deepEqual(toneFromLabels(["specialized (medical)", "informal"]), { formality: -0.4 });
  assert.deepEqual(toneFromLabels(["very informal", "offensive"]), { formality: -0.6, attitude: -0.8 });
  assert.deepEqual(toneFromLabels(["humorous", "old-fashioned"]), {});
  assert.deepEqual(toneFromLabels(undefined), {});
});

test("each named area's centre maps back to itself", () => {
  for (let i = 0; i < 5; i++) assert.equal(levelOf(levelCentre(i)), i);
  // On the line between two areas: the higher one, also where division isn't exact (0.6 / 0.4).
  assert.deepEqual([-0.6, -0.2, 0.2, 0.6].map(levelOf), [1, 2, 3, 4]);
  assert.deepEqual([-0.61, -0.21, 0.19, 0.59].map(levelOf), [0, 1, 2, 3]);
  assert.equal(toneText({ formality: 0.6, attitude: 0 }), "Formal · Neutral");
  assert.equal(levelOf(-1), 0);
  assert.equal(levelOf(1), 4);
});

test("your placement beats Cambridge, which beats Claude", () => {
  const store = applyOps(emptyStore(), [{ type: "addWord", at, word: draft(["disapproving"]) }]);
  const ai = { examples: [], collocations: [], prepositions: [], nuance: "", polish: [], generatedAt: at };
  assert.equal(toneText(toneOf(store.words.w)), "Disapproving");
  applyOps(store, [{ type: "setAi", at, wordId: "w", ai: { ...ai, tone: { formality: -0.35, attitude: 3 } } }]);
  assert.deepEqual(toneOf(store.words.w), { formality: -0.35, attitude: -0.4, sources: { formality: "Claude", attitude: "Cambridge" } });
  applyOps(store, [{ type: "setTone", at, wordId: "w", tone: { formality: 5, attitude: 0.1 } }]);
  assert.equal(toneText(toneOf(store.words.w)), "Formal · Neutral");
  // Saving the word again from Cambridge keeps your placement.
  applyOps(store, [{ type: "addWord", at, word: draft([]) }]);
  assert.equal(store.words.w.myTone?.formality, 1);
  applyOps(store, [{ type: "setTone", at, wordId: "w", tone: null }]);
  assert.equal(store.words.w.myTone, undefined);
});

test("the middle of the map is grey, and each side has its own colour", () => {
  const colours = [{}, { formality: 1 }, { formality: -1 }, { attitude: 1 }, { attitude: -1 }].map(toneColour);
  assert.equal(new Set(colours).size, 5);
});

test("labels come from the meaning and the entry head, not from variants or examples", () => {
  const lab = (s: string, cls = "usage") => `<span class="lab"><span class="${cls}">${s}</span></span>`;
  const html = `<html><body><div class="pr dictionary"><div class="entry-body__el">
    <div class="pos-header"><span class="headword">x</span>${lab("medical", "work_subject")}<span class="spellvar">${lab("formal")}</span></div>
    <div class="def-block" data-wl-senseid="A"><div class="ddef_h">${lab("informal")}<div class="def">one:</div></div><div class="examp">${lab("humorous")}<span class="eg">e</span></div></div>
    <div class="phrase-block"><div class="phrase-head"><span class="phrase-title">x it</span>${lab("offensive")}</div>
      <div class="def-block" data-wl-senseid="B"><div class="ddef_h"><div class="def">two:</div></div></div></div>
  </div></div></body></html>`;
  const senses = readAllSenses(new DOMParser().parseFromString(html, "text/html") as unknown as Document, "https://x/y");
  assert.deepEqual(senses.map((s) => s.labels), [["informal", "specialized (medical)"], ["offensive"]]);
});

test("'specialized' isn't repeated when Cambridge also names the subject", () => {
  const html = `<html><body><div class="pr dictionary"><div class="entry-body__el"><span class="headword">tort</span>
    <div class="def-block"><div class="ddef_h"><span class="usage">specialized</span> <span class="domain">LAW</span><div class="def">d</div></div></div></div></div></body></html>`;
  const [s] = readAllSenses(new DOMParser().parseFromString(html, "text/html") as unknown as Document, "https://x/y");
  assert.deepEqual(s.labels, ["specialized (law)"]);
});
