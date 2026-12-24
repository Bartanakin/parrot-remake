import { clampTone } from "./tone.ts";
import { tr } from "./i18n.ts";
import type { SimilarWord, Tone, Word } from "./types.ts";

/** Words close in meaning to a saved one, but elsewhere on the tone map. They come from AI or from you, never from Cambridge. */

export const MAX_SIMILAR = 5;

export const sameWord = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Keeps only complete entries: a missing position or note means the AI wasn't sure enough. The user's own ones (mine) need no note. */
export function cleanSimilar(raw: unknown, headword: string): SimilarWord[] {
  if (!Array.isArray(raw)) return [];
  const result: SimilarWord[] = [];
  for (const item of raw as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const { word, note = "", formality, attitude, mine } = item as Record<string, unknown>;
    if (typeof word !== "string" || typeof note !== "string") continue;
    if (typeof formality !== "number" || typeof attitude !== "number" || !Number.isFinite(formality) || !Number.isFinite(attitude)) continue;
    const text = word.replace(/\s+/g, " ").trim();
    const why = note.replace(/\s+/g, " ").trim().slice(0, 200);
    if (!text || text.length > 60 || (!why && mine !== true) || sameWord(text, headword) || result.some((s) => sameWord(s.word, text))) continue;
    result.push({ word: text, note: why, formality: clampTone(formality), attitude: clampTone(attitude), ...(mine === true ? { mine } : {}) });
    if (result.length === MAX_SIMILAR) break;
  }
  return result;
}

/** Why a similar word you typed can't be added yet, if anything. */
export function similarProblem(word: string, headword: string, others: SimilarWord[], tone?: Tone): string | undefined {
  if (!word) return tr("Type the word first.");
  if (sameWord(word, headword)) return tr("That's the same word.");
  if (others.some((s) => sameWord(s.word, word))) return tr("“{word}” is already on this card.", { word });
  return tone ? undefined : tr("Click the map to show where this word belongs.");
}

/** The ones you chose, or else Claude's from More context. */
export const similarOf = (w: Pick<Word, "similar" | "ai">): SimilarWord[] => w.similar ?? w.ai?.similar ?? [];

/** Adds new words after the ones already there. */
export const mergeSimilar = (have: SimilarWord[], extra: SimilarWord[]): SimilarWord[] => [
  ...have,
  ...extra.filter((e) => !have.some((h) => sameWord(h.word, e.word))),
];
