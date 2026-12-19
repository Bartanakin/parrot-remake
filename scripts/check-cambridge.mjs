// Checks that Parrot still reads Cambridge pages correctly (run after Cambridge changes its site).
import { DOMParser } from "linkedom";
const { readAllSenses } = await import(new URL(process.argv[2] ?? "file:./src/shared/cambridge.ts", `file:///${process.cwd().replace(/\\/g, "/")}/`).href);
const out = {};
for (const w of ["reluctant", "run", "look"]) {
  const url = "https://dictionary.cambridge.org/dictionary/english/" + w;
  const html = await (await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0" } })).text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const s = readAllSenses(doc, url);
  out[w] = {
    count: s.length,
    uniqueIds: new Set(s.map((x) => x.id)).size,
    first: s[0],
    sample: s.filter((_, i) => i % 12 === 5).map((x) => [x.id, x.headword, x.pos, x.guideword, x.level, x.definition.slice(0, 50), x.grammar.join(" | ")]),
  };
}
console.log(JSON.stringify(out, null, 1));
