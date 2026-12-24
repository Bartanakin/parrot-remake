import { clampTone, toneOf } from "./tone.ts";
import { cleanSimilar, mergeSimilar, sameWord, similarOf } from "./similar.ts";
import type { AiField, Op, SimilarWord, Store, Tone, Word } from "./types.ts";

/**
 * Filling in your own fields with an AI's help, through the MCP server: what it gets to know about a word,
 * and what may be saved from its answer.
 */

/** Words sent at a time: few enough to work through carefully, with similar words included. */
export const BATCH = 25;

export const hasFullTone = (w: Word) => {
  const t = toneOf(w);
  return t.formality !== undefined && t.attitude !== undefined;
};
export const isMissing = (w: Word, field: AiField) => (field === "polish" ? !w.myPolish : !hasFullTone(w));
const hasDeclined = (w: Word, field: AiField) => !!w.declined?.includes(field);
const FIELDS: AiField[] = ["polish", "tone"];
/** Words where your Polish or the tone is still missing, unless you turned a suggestion for it down. Hints are yours alone. */
export const hasGaps = (w: Word) => FIELDS.some((f) => isMissing(w, f) && !hasDeclined(w, f));
/** What an AI gets to know about each word. Personal notes and photos stay out of it. */
export const exportRows = (words: Word[]) =>
  words.map((w) => {
    const skip = FIELDS.filter((f) => isMissing(w, f) && hasDeclined(w, f));
    const current: Record<string, unknown> = {};
    if (w.myPolish) current.polish = w.myPolish;
    if (hasFullTone(w)) {
      const t = toneOf(w);
      current.formality = Number(t.formality!.toFixed(2));
      current.attitude = Number(t.attitude!.toFixed(2));
    }
    if (similarOf(w).length) current.similar = similarOf(w).map((s) => s.word);
    return {
      id: w.id,
      word: w.headword,
      pos: w.pos,
      topic: w.guideword,
      definition: w.definition,
      examples: w.examples.length ? w.examples.slice(0, 2) : undefined,
      cambridge_labels: w.labels?.length ? w.labels : undefined,
      cambridge_polish: w.polish.length ? w.polish : undefined,
      current: Object.keys(current).length ? current : undefined,
      skip: skip.length ? skip : undefined,
    };
  });

export interface Suggestion {
  wordId: string;
  field: "polish" | "tone" | "similar";
  /** The Polish translation; you can edit it before saving. */
  text: string;
  tone?: Tone;
  /** One suggestion per similar word, so each can be ticked by itself. */
  similar?: SimilarWord;
  accepted: boolean;
}

/** One translation only, even if the AI lists several. Phrases keep their commas: they can belong there. */
export const onePolish = (text: string, headword: string) => (/\s/.test(headword.trim()) ? text : text.split(/[,;/]/)[0].trim());

/** Reads the AI's values, one object per word with its id. Only empty fields are accepted: replacements of your own text aren't, nor (unless
 * askedAgain) fields you turned down before. */
export function readAnswer(store: Store, words: unknown[], askedAgain = false): Suggestion[] {
  const suggestions = new Map<string, Suggestion>();
  const add = (s: Suggestion) => suggestions.set(`${s.wordId}|${s.field}|${s.similar?.word.toLowerCase() ?? ""}`, s);
  const wanted = (w: Word, field: AiField) => askedAgain || !hasDeclined(w, field);
  for (const row of words) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const w = typeof r.id === "string" && Object.hasOwn(store.words, r.id) ? store.words[r.id] : undefined;
    if (!w) continue;
    const mine = w.myPolish;
    const text = typeof r.polish === "string" ? onePolish(r.polish.replace(/\s+/g, " ").trim().slice(0, 200), w.headword) : "";
    if (text && text !== mine) add({ wordId: w.id, field: "polish", text, accepted: !mine && wanted(w, "polish") });
    for (const similar of cleanSimilar(r.similar, w.headword)) {
      if (similarOf(w).some((s) => sameWord(s.word, similar.word))) continue;
      add({ wordId: w.id, field: "similar", text: "", similar, accepted: true });
    }
    const now = toneOf(w);
    const num = (v: unknown, known?: number) => (typeof v === "number" && Number.isFinite(v) ? clampTone(v) : known);
    const formality = num(r.formality, now.formality);
    const attitude = num(r.attitude, now.attitude);
    if (formality === undefined || attitude === undefined) continue;
    const near = (a: number, b?: number) => b !== undefined && Math.abs(a - b) < 0.05;
    if (near(formality, now.formality) && near(attitude, now.attitude)) continue;
    const full = now.formality !== undefined && now.attitude !== undefined;
    add({
      wordId: w.id,
      field: "tone",
      text: "",
      tone: { formality, attitude },
      accepted: !full && wanted(w, "tone"),
    });
  }
  return [...suggestions.values()];
}

/** The changes for the accepted suggestions. */
export function acceptedOps(store: Store, suggestions: Suggestion[], at: string): Op[] {
  const similar = new Map<string, SimilarWord[]>();
  for (const s of suggestions) {
    if (s.accepted && s.similar) similar.set(s.wordId, [...(similar.get(s.wordId) ?? []), s.similar]);
  }
  const ops = suggestions.flatMap((s): Op[] => {
    if (s.field === "similar") return []; // saved per word, below
    if (!s.accepted || (s.field === "polish" && !s.text.trim())) return [];
    if (s.field === "tone") return s.tone ? [{ type: "setTone", at, wordId: s.wordId, tone: s.tone }] : [];
    return [{ type: "setPolish", at, wordId: s.wordId, text: s.text }];
  });
  for (const [wordId, extra] of similar) {
    const w = store.words[wordId];
    if (w) ops.push({ type: "setSimilar", at, wordId, similar: mergeSimilar(similarOf(w), extra) });
  }
  return ops;
}
