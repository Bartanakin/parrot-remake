import assert from "node:assert/strict";
import { test } from "node:test";
import { isStarted, readQuiz, resumeQuiz, type Quiz } from "./paused.ts";
import { emptyStore } from "./store.ts";
import type { Word } from "./types.ts";

const storeWith = (words: Record<string, Partial<Word>>) => ({ ...emptyStore(), words: words as Record<string, Word> });
const quiz: Quiz = { mode: "listen", queue: ["a", "b", "c", "d"], index: 1, known: 1, revealed: true, answer: "bee" };

test("a paused quiz continues at the same card", () => {
  const store = storeWith({ a: { learntAt: "x" }, b: {}, c: {}, d: {} });
  assert.deepEqual(resumeQuiz(quiz, store), quiz);
  assert.deepEqual(readQuiz(JSON.stringify(quiz)), quiz);
});

test("cards deleted or learnt in the meantime are left out", () => {
  assert.deepEqual(resumeQuiz(quiz, storeWith({ b: {}, c: { learntAt: "x" }, d: {} }))?.queue, ["a", "b", "d"]);
  // The card it stopped at is gone: the next one starts unturned.
  const next = resumeQuiz(quiz, storeWith({ d: {} }));
  assert.deepEqual([next?.queue, next?.index, next?.revealed, next?.answer], [["a", "d"], 1, false, undefined]);
  assert.equal(resumeQuiz(quiz, storeWith({ a: {} })), undefined);
});

test("a quiz only opened isn't remembered, and damaged data is ignored", () => {
  assert.equal(isStarted({ ...quiz, index: 0, revealed: false }), false);
  assert.equal(isStarted({ ...quiz, index: 0 }), true);
  for (const bad of [null, "{", "3", "{}"]) assert.equal(readQuiz(bad), undefined);
});
