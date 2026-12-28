import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { pl } from "../app/pl.ts";
import { setLanguage, tr } from "./i18n.ts";

const src = join(import.meta.dirname, "..");
afterEach(() => setLanguage("en"));

/** Every text the app, the shared code or the table passes to tr() or msg(). */
function usedTexts(): Set<string> {
  const files = ["app", "shared", "widget"].flatMap((dir) => readdirSync(join(src, dir)).map((f) => join(src, dir, f)));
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
  const changes = (n: number) => tr("{n} {n|change|changes} to sync", { n });
  assert.deepEqual([1, 2, 0].map(changes), ["1 change to sync", "2 changes to sync", "0 changes to sync"]);
  setLanguage("pl", pl);
  assert.deepEqual(
    [0, 1, 2, 5, 12, 21, 22, 112, 124].map((n) => changes(n).replace(" do synchronizacji", "")),
    ["0 zmian", "1 zmiana", "2 zmiany", "5 zmian", "12 zmian", "21 zmian", "22 zmiany", "112 zmian", "124 zmiany"],
  );
});

test("a text without a translation stays English, and values are put in untouched", () => {
  setLanguage("pl", {});
  assert.equal(tr("{n} {n|change|changes} to sync", { n: 5 }), "5 changes to sync");
  assert.equal(tr("Added “{word}”", { word: "{n} $&" }), "Added “{n} $&”");
});

test("the tour names the buttons as the app does, with a file for each language", () => {
  const tour = join(src, "../plugin/skills/parrot-tour");
  assert.deepEqual(readdirSync(join(tour, "names")), ["pl.md"]); // a new language: check its file here too
  assert.ok(readFileSync(join(tour, "SKILL.md"), "utf8").includes("names/pl.md"));
  const rows = [...readFileSync(join(tour, "names/pl.md"), "utf8").matchAll(/^\| (.+?) \| (.+?) \|\r?$/gm)].slice(1).map((m) => [m[1], m[2]]);
  assert.ok(rows.length > 25);
  const plain = (s: string) => s.replace("&amp;", "&").replace(" ↗", "");
  const names = new Map(Object.entries(pl).map(([en, polish]) => [plain(en), plain(polish)]));
  for (const [en, polish] of rows) assert.equal(names.get(en), polish, en);
});
