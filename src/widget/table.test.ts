import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bundle } from "../../scripts/build-widget.mjs";
import { type Choice, choicesText, type Suggested } from "./choices.ts";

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

test("widget/table.js is up to date (npm run build:widget)", async () => {
  const { outputFiles } = await bundle(false);
  assert.ok(outputFiles![0].text === readFileSync("widget/table.js", "utf8").replaceAll("\r\n", "\n"), "run npm run build:widget");
});
