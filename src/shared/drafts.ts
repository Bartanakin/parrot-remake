import { onePolish, type Suggestion } from "./aifill.ts";
import { cleanSimilar, mergeSimilar, sameWord } from "./similar.ts";
import { clampTone, toneOf } from "./tone.ts";
import type { AiContext, Op, ScratchDraft, ScratchItem, SimilarWord, Store, Tone, Word } from "./types.ts";

/**
 * Drafts: words an AI found in a transcript. They wait on the scratch list, with everything it
 * suggested, until you pair them with a Cambridge meaning. Only then do they become cards.
 */

/** Cambridge's own search, which already finds "trifled with" and "a storm in a teacup". The part after # stays in the browser. */
export const lookupUrl = (text: string, draftId?: string) =>
  `https://dictionary.cambridge.org/search/direct/?datasetsearch=english&q=${encodeURIComponent(text)}${draftId ? `#parrot=${draftId}` : ""}`;

const FILLERS = new Set("a an the to someone somebody sb something sth somewhere one ones oneself your yourself his him himself her herself their them themselves its it my me myself our us s".split(" "));
const core = (text: string) => {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ");
  return words.filter((w) => !FILLERS.has(w)).join(" ") || words.join(" ");
};
/** "trifle with" and Cambridge's "trifle with someone/something" are the same thing. */
export const sameEntry = (a: string, b: string) => core(a) === core(b);

export interface DraftRow {
  text: string;
  draft: ScratchDraft;
  /** Meanings of this word you already have in Parrot. */
  known: Word[];
  /** Already waiting on the scratch list as a draft. */
  waiting: boolean;
  accepted: boolean;
  /** Set when you are correcting one that is on the scratch list already. */
  item?: ScratchItem;
  /** The id of the plain note it was prepared from, which may be spelt differently ("trifled with"). */
  jotted?: string;
}

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Reads what the AI found, one object per word. Words you already have aren't accepted: it may be the same meaning. */
export function readDrafts(store: Store, items: unknown[]): { rows: DraftRow[]; skipped: number } {
  const rows: DraftRow[] = [];
  let skipped = 0;
  for (const item of items) {
    const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const text = line(r.word, 100);
    const meaning = line(r.meaning, 400);
    if (!text || !meaning || rows.some((o) => sameWord(o.text, text) && o.draft.meaning === meaning)) {
      skipped++;
      continue;
    }
    const draft: ScratchDraft = { meaning };
    const pos = line(r.pos, 40);
    if (pos) draft.pos = pos;
    const polish = onePolish(line(r.polish, 200), text);
    if (polish) draft.polish = polish;
    const { formality, attitude } = r;
    if (typeof formality === "number" && typeof attitude === "number" && Number.isFinite(formality) && Number.isFinite(attitude)) {
      draft.tone = { formality: clampTone(formality), attitude: clampTone(attitude) };
    }
    const similar = cleanSimilar(r.similar, text);
    if (similar.length) draft.similar = similar;
    const context = line(r.context, 1000);
    if (context) draft.context = context;
    const unsure = line(r.unsure, 200);
    if (unsure) draft.unsure = unsure;
    const lookup = (Array.isArray(r.lookup) ? r.lookup : []).map((l) => line(l, 100)).filter((l) => l && !sameWord(l, text)).slice(0, 3);
    if (lookup.length) draft.lookup = lookup;
    const known = Object.values(store.words).filter((w) => sameEntry(w.headword, text));
    const waiting = Object.values(store.scratch ?? {}).some((s) => s.draft && sameEntry(s.text, text));
    rows.push({ text, draft, known, waiting, accepted: !known.length && !waiting, jotted: line(r.jotted, 100) || undefined });
  }
  return { rows, skipped };
}

const AROUND = 3 * 60 * 60 * 1000;
/** The words you added closest in time to a note: they may come from the same book or film, which helps you remember it. */
export function addedAround(store: Store, item: ScratchItem): { word: string; minutes: number; context?: string }[] {
  const minutes = (at: string) => Math.round((Date.parse(at) - Date.parse(item.addedAt)) / 60000);
  return [
    ...Object.values(store.words).map((w) => ({ word: w.headword, at: w.addedAt, context: w.myContext })),
    ...Object.values(store.scratch ?? {}).filter((s) => s.id !== item.id).map((s) => ({ word: s.text, at: s.addedAt, context: s.draft?.context ?? s.note })),
  ]
    .filter((o) => Math.abs(Date.parse(o.at) - Date.parse(item.addedAt)) <= AROUND)
    .map((o) => ({ word: o.word, minutes: minutes(o.at), context: o.context }))
    .sort((a, b) => Math.abs(a.minutes) - Math.abs(b.minutes))
    .slice(0, 5);
}

/** A draft from the scratch list, opened again to correct it. */
export const editRow = (store: Store, item: ScratchItem): DraftRow => ({
  text: item.text,
  draft: structuredClone(item.draft!),
  known: Object.values(store.words).filter((w) => sameEntry(w.headword, item.text)),
  waiting: false,
  accepted: true,
  item,
});

const ROW = "draft-";
/** The draft as a card, for the parts of the app that show cards. It isn't saved like this. */
export function draftCard(rows: DraftRow[], id: string): Word | undefined {
  const r = id.startsWith(ROW) ? rows[Number(id.slice(ROW.length))] : undefined;
  return r && { id, headword: r.text, pos: r.draft.pos, definition: r.draft.meaning, grammar: [], examples: [], polish: [], url: "", listId: "", addedAt: "", updatedAt: "", reviews: [] };
}

/** What can be changed in the drafts, in the form the "Edit the draft" screen uses. Polish and tone are always there, so you can fill them in. */
export const draftSuggestions = (rows: DraftRow[]): Suggestion[] =>
  rows.flatMap(({ draft: d }, i): Suggestion[] => {
    const wordId = ROW + i;
    return [
      { wordId, field: "polish", text: d.polish ?? "", accepted: true },
      { wordId, field: "tone", text: "", tone: d.tone, accepted: true },
      ...(d.similar ?? []).map((similar): Suggestion => ({ wordId, field: "similar", text: "", similar, accepted: true })),
    ];
  });

/** Puts the ticked suggestions back into their drafts. */
export function withSuggestions(rows: DraftRow[], suggestions: Suggestion[]): DraftRow[] {
  return rows.map((r, i) => {
    const mine = suggestions.filter((s) => s.wordId === ROW + i && s.accepted);
    const { polish: _p, tone: before, placed, similar: _s, ...rest } = r.draft;
    const draft: ScratchDraft = rest;
    const polish = mine.find((s) => s.field === "polish")?.text.trim();
    if (polish) draft.polish = polish;
    const tone = mine.find((s) => s.field === "tone")?.tone;
    if (tone) {
      draft.tone = tone;
      if (placed || tone.formality !== before?.formality || tone.attitude !== before?.attitude) draft.placed = true;
    }
    const similar = mine.flatMap((s) => s.similar ?? []).filter((s) => !sameWord(s.word, r.text));
    if (similar.length) draft.similar = similar;
    return { ...r, draft };
  });
}

/** Puts the ticked ones on the scratch list. A plain note of the same word there is replaced; what you wrote in it and its date are kept. */
export function draftOps(store: Store, rows: DraftRow[], at: string, newId: () => string): Op[] {
  return rows.flatMap((r): Op[] => {
    const text = r.text.trim();
    if (!r.accepted || !text) return [];
    // Corrected in place, unless it was paired or removed in the meantime.
    if (r.item) return store.scratch?.[r.item.id] ? [{ type: "addScratch", at, item: { ...r.item, text, draft: r.draft } }] : [];
    const plain = Object.values(store.scratch ?? {}).filter((s) => !s.draft && (s.id === r.jotted || sameWord(s.text, text)));
    const addedAt = plain.map((s) => s.addedAt).sort()[0] ?? at;
    const note = plain.map((s) => s.note).filter(Boolean).join("; ") || undefined;
    return [
      ...plain.map((s): Op => ({ type: "removeScratch", at, id: s.id })),
      { type: "addScratch", at, item: { id: newId(), text, note, addedAt, draft: r.draft } },
    ];
  });
}

/** Where the word goes on the map: your own placement first, then Cambridge's labels, then the draft. */
export const draftTone = (draft: ScratchDraft | undefined, have: { myTone?: Tone; labels?: string[]; aiTone?: Tone }) => {
  const tone = have.aiTone ?? draft?.tone;
  return toneOf({ myTone: have.myTone ?? (draft?.placed ? draft.tone : undefined), labels: have.labels, ai: tone && ({ tone } as AiContext) });
};

/** An earlier note stays; the new situation goes under it. */
export const joinContext = (have?: string, extra?: string) => (have && extra && have.includes(extra) ? have : [have, extra].filter(Boolean).join("\n\n"));

/** What pairing does besides saving the word and the fields of the form: similar words come along, and the draft is done. */
export function pairOps(item: ScratchItem, wordId: string, have: SimilarWord[], at: string): Op[] {
  const similar = item.draft?.similar ?? [];
  return [
    ...(similar.length ? [{ type: "setSimilar", at, wordId, similar: mergeSimilar(have, similar) } as Op] : []),
    { type: "removeScratch", at, id: item.id },
  ];
}

const OWN = "own-";
/** Saved without Cambridge: its definition is the AI's. */
export const isOwnCard = (w: Pick<Word, "id">) => w.id.startsWith(OWN);

const BY_HAND = `${OWN}hand-`;
/** Typed in by you, so its meaning isn't the AI's either. */
export const isHandMade = (w: Pick<Word, "id">) => w.id.startsWith(BY_HAND);

/** A word typed in by hand. It needs the word and its meaning, in English or Polish. */
export function handMadeOps(typed: { word: string; meaning: string; polish: string }, listId: string, at: string, newId: string): Op[] {
  const clean = (v: string) => v.replace(/\s+/g, " ").trim();
  const [headword, definition, polish] = [typed.word, typed.meaning, typed.polish].map(clean);
  if (!headword || !(definition || polish)) return [];
  const wordId = BY_HAND + newId;
  return [
    { type: "addWord", at, listId, word: { id: wordId, headword, definition, grammar: [], examples: [], polish: [], url: lookupUrl(headword) } },
    ...(polish ? [{ type: "setPolish", at, wordId, text: polish } as Op] : []),
  ];
}

/** For phrases Cambridge doesn't have: a card straight from the draft. */
export function ownCardOps(item: ScratchItem, at: string, listId?: string): Op[] {
  const d = item.draft;
  if (!d) return [];
  const wordId = OWN + item.id;
  return [
    { type: "addWord", at, listId, word: { id: wordId, headword: item.text, pos: d.pos, definition: d.meaning, grammar: [], examples: [], polish: [], url: lookupUrl(item.text) } },
    ...(d.polish ? [{ type: "setPolish", at, wordId, text: d.polish } as Op] : []),
    ...(d.context ? [{ type: "setContext", at, wordId, text: d.context } as Op] : []),
    ...(d.tone ? [{ type: "setTone", at, wordId, tone: d.tone } as Op] : []),
    ...pairOps(item, wordId, [], at),
  ];
}
