import type { Pronunciation, WordDraft } from "./types.ts";

/** Reads Cambridge Dictionary entry pages (checked against the live site, December 2026). */

export const CAMBRIDGE = "https://dictionary.cambridge.org";

/** Cambridge's one-letter grammar codes, spelled out. */
const GRAMMAR_CODES: Record<string, string> = {
  I: "intransitive",
  T: "transitive",
  C: "countable",
  U: "uncountable",
  S: "singular",
  L: "linking verb",
};

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";

function absolute(src: string | null | undefined): string | undefined {
  if (!src) return undefined;
  return new URL(src, CAMBRIDGE).href;
}

function pron(block: Element, region: "uk" | "us"): Pronunciation | undefined {
  const el = block.querySelector(`.${region}.dpron-i`);
  if (!el) return undefined;
  const ipa = text(el.querySelector(".ipa"));
  const audio = absolute(el.querySelector('source[type="audio/mpeg"]')?.getAttribute("src"));
  return ipa || audio ? { ipa: ipa || undefined, audio } : undefined;
}

/** The first dictionary on the page (Cambridge Advanced Learner's); later ones repeat the word. */
export function firstDictionary(doc: Document): Element | null {
  return doc.querySelector(".pr.dictionary") ?? doc.querySelector(".entry-body");
}

export function entryBlocks(doc: Document): Element[] {
  const dict = firstDictionary(doc);
  return dict ? [...dict.querySelectorAll(".entry-body__el, .pv-block, .idiom-block")] : [];
}

/**
 * Usage labels ("informal", "disapproving") and subject labels ("medical") for one meaning:
 * its own, plus those that apply to the whole entry (or to the phrase, for phrases inside an entry).
 */
function usageLabels(block: Element, def: Element): string[] {
  const phraseHead = def.closest(".phrase-block")?.querySelector(".phrase-head");
  const entryHead = block.querySelector(".pos-header") ?? block.querySelector(".di-head, .idiom-block .di-title");
  const heads = [def.querySelector(".ddef_h"), phraseHead ?? entryHead];
  const labels = heads.flatMap((head) =>
    [...(head?.querySelectorAll(".usage, .domain, .work_subject") ?? [])]
      // Not labels on spelling variants, pronunciations or irregular forms.
      .filter((l) => !l.closest(".spellvar, .dpron-i, .irreg-infls, .var"))
      .map((l) => (l.classList.contains("usage") ? text(l) : `specialized (${text(l).toLowerCase()})`)),
  );
  const unique = [...new Set(labels.filter(Boolean))];
  // "specialized" + "specialized (law)" says the same thing twice.
  return unique.some((l) => l.startsWith("specialized (")) ? unique.filter((l) => l !== "specialized") : unique;
}

/** Cambridge's picture for a meaning. The big one opens when you click it on their page. */
export interface Picture {
  thumb: string;
  full: string;
}

function picture(def: Element): Picture | undefined {
  const thumb = absolute(def.querySelector(".dimg [src]")?.getAttribute("src"));
  return thumb ? { thumb, full: thumb.replace("/images/thumb/", "/images/full/") } : undefined;
}

/** One draft per meaning (def-block) inside an entry block. */
export function readSenses(block: Element, pageUrl: string): { el: Element; draft: WordDraft; picture?: Picture }[] {
  const headword = text(block.querySelector(".headword")) || text(block.ownerDocument.querySelector(".headword"));
  const pos = text(block.querySelector(".posgram .pos")) || undefined;
  const uk = pron(block, "uk");
  const us = pron(block, "us");
  return [...block.querySelectorAll(".def-block")].map((el, i) => {
    const sense = el.closest(".dsense");
    const examples = [...el.querySelectorAll(".examp .eg")].map(text).filter(Boolean);
    const codes = [...el.querySelectorAll(".gram .gc, .ddef-info .gc")].map((c) => GRAMMAR_CODES[text(c)] ?? text(c));
    // Cambridge prints the typical preposition or collocate in bold inside examples ("reluctant <b>to</b> leave").
    const bold = [...el.querySelectorAll(".examp .lu, .examp .b")].map((b) => {
      const t = text(b);
      return t.toLowerCase().includes(headword.toLowerCase()) ? t : `${headword} ${t}`;
    });
    const grammar = [...new Set([...codes, ...bold].filter(Boolean))];
    const id = el.getAttribute("data-wl-senseid") || `${headword}|${pos ?? ""}|${i}`;
    // Phrases inside an entry (e.g. "be reluctant to") have their own headword.
    const phrase = text(el.closest(".phrase-block")?.querySelector(".phrase-title"));
    return {
      el,
      picture: picture(el),
      draft: {
        id,
        headword: phrase || headword,
        pos,
        uk,
        us,
        guideword: text(sense?.querySelector(".dsense_gw span, .guideword span")) || undefined,
        level: text(el.querySelector(".epp-xref")) || undefined,
        definition: text(el.querySelector(".def")).replace(/:$/, ""),
        grammar,
        labels: usageLabels(block, el),
        examples,
        polish: [],
        url: pageUrl.split("#")[0],
      },
    };
  });
}

export function readAllSenses(doc: Document, pageUrl: string): WordDraft[] {
  return entryBlocks(doc).flatMap((b) => readSenses(b, pageUrl).map((s) => s.draft));
}

/** Polish translations of a headword from the English–Polish dictionary, by part of speech. */
export async function fetchPolish(headword: string): Promise<Map<string, string[]>> {
  const slug = encodeURIComponent(headword.toLowerCase().replace(/\s+/g, "-"));
  const res = await fetch(`${CAMBRIDGE}/dictionary/english-polish/${slug}`, { credentials: "include" });
  const result = new Map<string, string[]>();
  if (!res.ok) return result;
  const doc = new DOMParser().parseFromString(await res.text(), "text/html");
  const dict = firstDictionary(doc);
  if (!dict) return result;
  for (const block of dict.querySelectorAll(".entry-body__el")) {
    const blockHead = text(block.querySelector(".headword"));
    if (blockHead && blockHead.toLowerCase() !== headword.toLowerCase()) continue;
    const pos = text(block.querySelector(".pos")) || "";
    const trans = [...block.querySelectorAll(".trans.dtrans-se")].map(text).filter(Boolean);
    result.set(pos, [...new Set([...(result.get(pos) ?? []), ...trans])]);
  }
  return result;
}

export function polishFor(map: Map<string, string[]>, pos?: string): string[] {
  return map.get(pos ?? "") ?? map.get("") ?? [...map.values()][0] ?? [];
}
