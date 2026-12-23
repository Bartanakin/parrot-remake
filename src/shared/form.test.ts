import assert from "node:assert/strict";
import { test } from "node:test";
import { DOMParser } from "linkedom";
import { entryBlocks, readSenses } from "./cambridge.ts";
import { fromDataUrl } from "./image.ts";
import { similarProblem } from "./similar.ts";

test("a picture belongs to its own meaning, and the big version is used", () => {
  const html = `<html><body><div class="pr dictionary"><div class="entry-body__el"><span class="headword">apple</span>
    <div class="def-block" data-wl-senseid="A"><div class="def">a fruit</div><div class="dimg"><amp-state></amp-state><amp-img src="/images/thumb/apple.jpg?version=6"><img src="/images/thumb/apple.jpg?version=6"></amp-img></div></div>
    <div class="def-block" data-wl-senseid="B"><div class="def">a tree</div></div></div></div></body></html>`;
  const doc = new DOMParser().parseFromString(html, "text/html") as unknown as Document;
  const [a, b] = readSenses(entryBlocks(doc)[0], "https://x/y");
  assert.deepEqual(a.picture, {
    thumb: "https://dictionary.cambridge.org/images/thumb/apple.jpg?version=6",
    full: "https://dictionary.cambridge.org/images/full/apple.jpg?version=6",
  });
  assert.equal(b.picture, undefined);
  assert.ok(!("picture" in a.draft)); // it isn't part of the saved word
});

test("a similar word needs a name of its own and a place on the map", () => {
  const tone = { formality: 0, attitude: 0 };
  const have = [{ word: "toy with", note: "", ...tone }];
  assert.match(similarProblem("", "trifle with", have, tone)!, /Type the word/);
  assert.match(similarProblem("Trifle with", "trifle with", have, tone)!, /same word/);
  assert.match(similarProblem("Toy with", "trifle with", have, tone)!, /already/);
  assert.match(similarProblem("mess with", "trifle with", have)!, /map/);
  assert.equal(similarProblem("mess with", "trifle with", have, tone), undefined);
});

test("a picture survives the trip to the background script", async () => {
  const blob = fromDataUrl(`data:image/png;base64,${btoa("\x89PNG\xff\x00")}`);
  assert.equal(blob.type, "image/png");
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [0x89, 0x50, 0x4e, 0x47, 0xff, 0]);
});
