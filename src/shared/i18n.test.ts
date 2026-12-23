import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { pl } from "../app/pl.ts";
import { setLanguage, tr } from "./i18n.ts";

const src = join(import.meta.dirname, "..");
afterEach(() => setLanguage("en"));

/** Every text the app or the shared code passes to tr() or msg(). */
function usedTexts(): Set<string> {
  const files = ["app", "shared"].flatMap((dir) => readdirSync(join(src, dir)).map((f) => join(src, dir, f)));
  const code = files.filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith("i18n.ts")).map((f) => readFileSync(f, "utf8"));
  return new Set(code.flatMap((c) => [...c.matchAll(/\b(?:tr|msg)\(\s*("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]) as string)));
}

test("every text has a Polish version, and none is left over", () => {
  const used = usedTexts();
  assert.ok(used.size > 200);
  assert.deepEqual([...used].filter((t) => !(t in pl)), [], "missing in pl.ts");
  assert.deepEqual(Object.keys(pl).filter((t) => !used.has(t)), [], "no longer used");
});

test("Polish texts keep the values and have three plural forms", () => {
  const names = (s: string) => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort();
  for (const [en, polish] of Object.entries(pl)) {
    assert.deepEqual(names(polish), names(en), en);
    for (const [, forms] of polish.matchAll(/\{\w+\|([^}]*)\}/g)) assert.equal(forms.split("|").length, 3, en);
    // They go into HTML attributes as they are.
    assert.ok(!polish.includes('"'), en);
  }
});

test("plural forms", () => {
  const words = (n: number) => tr("Copy {n} {n|word|words}", { n });
  assert.deepEqual([1, 2, 0].map(words), ["Copy 1 word", "Copy 2 words", "Copy 0 words"]);
  setLanguage("pl", pl);
  assert.deepEqual(
    [0, 1, 2, 5, 12, 21, 22, 112, 124].map((n) => words(n).replace("Kopiuj ", "")),
    ["0 słów", "1 słowo", "2 słowa", "5 słów", "12 słów", "21 słów", "22 słowa", "112 słów", "124 słowa"],
  );
});

test("a text without a translation stays English, and values are put in untouched", () => {
  setLanguage("pl", {});
  assert.equal(tr("Copy {n} {n|word|words}", { n: 5 }), "Copy 5 words");
  assert.equal(tr("Added “{word}”", { word: "{n} $&" }), "Added “{n} $&”");
});
