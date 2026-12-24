import { ATTITUDE_RANGES, clampTone, FORMALITY_RANGES, toneOf } from "./tone.ts";
import { cleanSimilar, mergeSimilar, sameWord, similarOf } from "./similar.ts";
import { tr } from "./i18n.ts";
import type { AiField, Op, SimilarWord, Store, Tone, Word } from "./types.ts";

/**
 * Filling in your own fields with help from any AI: a text to give it, and a reader for its answer.
 * Nothing is saved from here: the app shows the suggestions first.
 */

/** Small enough for a chat to answer in full, with similar words included. */
export const BATCH = 25;

export const hasFullTone = (w: Word) => {
  const t = toneOf(w);
  return t.formality !== undefined && t.attitude !== undefined;
};
const isMissing = (w: Word, field: AiField) => (field === "polish" ? !w.myPolish : !hasFullTone(w));
const hasDeclined = (w: Word, field: AiField) => !!w.declined?.includes(field);
const FIELDS: AiField[] = ["polish", "tone"];
/** Words where your Polish or the tone is still missing, unless you turned a suggestion for it down. Hints are yours alone. */
export const hasGaps = (w: Word) => FIELDS.some((f) => isMissing(w, f) && !hasDeclined(w, f));
/** Left out of the export only because you turned suggestions down. */
export const isSkipped = (w: Word) => !hasGaps(w) && FIELDS.some((f) => isMissing(w, f));

const INSTRUCTIONS = `I'm a Polish speaker learning English, and these are words from my vocabulary app. Please suggest values for my custom fields.

Each word is ONE specific meaning: the one in "definition". Ignore the word's other meanings.

Fields to suggest:
- "polish": the ONE most natural Polish translation of exactly this meaning. No alternatives, synonyms or notes. "cambridge_polish" is often weak, so don't rely on it.
- "formality": a number from -1 to 1. -0.8 vulgar, -0.4 informal (not for formal writing), 0 casual (everyday, like most phrasal verbs), 0.4 standard (a bit stilted in casual talk, like "continue"), 0.8 formal or specialised.
- "attitude": a number from -1 to 1. -0.8 offensive, -0.4 disapproving, 0 neutral, 0.4 approving, 0.8 admiring. Most words are 0.
- "similar": up to 5 words or phrases close in meaning to this one but at a DIFFERENT place on these two scales, e.g. for "trifle with": "toy with", "mess with". Each needs "word", its own "formality" and "attitude", and "note": at most 12 words in English on how it differs. They must share this exact meaning and be in real use today. Vulgar ones are fine. If you have any doubt about a word, its meaning or its place, leave it out: two certain words are better than five, and an empty list is a good answer.
My app turns the numbers into labels, so stay inside the range of the label you mean. Formality: ${FORMALITY_RANGES}. Attitude: ${ATTITUDE_RANGES}. A slightly formal word is 0.6 to 0.7, not 0.5.
Values in between are fine for the two numbers. They must agree with "cambridge_labels" when there are any.

"current" shows what I already have. Leave those fields out unless mine is clearly wrong. "skip" lists fields I don't want suggestions for: always leave those out ("tone" means both "formality" and "attitude").

Answer with ONLY a JSON array, one object per word, copying "id" exactly:
[{"id": "...", "polish": "...", "formality": 0, "attitude": 0, "similar": [{"word": "...", "formality": 0, "attitude": 0, "note": "..."}]}]`;

/** What an AI gets to know about each word. Personal notes and photos stay out of it. */
export const exportRows = (words: Word[], askAgain = false) =>
  words.map((w) => {
    const skip = askAgain ? [] : FIELDS.filter((f) => isMissing(w, f) && hasDeclined(w, f));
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

/** The text to paste into an AI chat, or to save as a file for an AI agent.
 * askAgain: also ask for fields where you turned a suggestion down. */
export function exportForAi(words: Word[], askAgain = false): string {
  const rows = exportRows(words, askAgain).map((r) => JSON.stringify(r));
  return `${INSTRUCTIONS}\n\nWords (${words.length}):\n[\n${rows.join(",\n")}\n]\n`;
}

export interface Suggestion {
  wordId: string;
  field: "polish" | "tone" | "similar";
  /** The Polish translation; you can edit it before saving. */
  text: string;
  tone?: Tone;
  /** One suggestion per similar word, so each can be ticked by itself. */
  similar?: SimilarWord;
  /** What you have now, if the suggestion would replace it. */
  replaces?: string | Tone;
  accepted: boolean;
}

/** Finds the JSON in an answer, also when there is chat text or a code block around it. */
export function findJson(answer: string): unknown {
  const tries = [answer.trim(), ...[...answer.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1])];
  for (const [open, close] of ["[]", "{}"]) {
    const from = answer.indexOf(open);
    const to = answer.lastIndexOf(close);
    if (from >= 0 && to > from) tries.push(answer.slice(from, to + 1));
  }
  for (const t of tries) {
    try {
      const value = JSON.parse(t) as unknown;
      if (value && typeof value === "object") return value;
    } catch {
      // try the next one
    }
  }
  throw new Error(tr("Couldn't find complete JSON in this answer. It may have been cut off: ask the AI to send only the JSON array again, or use fewer words at a time."));
}

/** One translation only, even if the AI lists several. Phrases keep their commas: they can belong there. */
export const onePolish = (text: string, headword: string) => (/\s/.test(headword.trim()) ? text : text.split(/[,;/]/)[0].trim());

/** Reads the AI's answer. Suggestions for empty fields start ticked; replacements of your own text, and fields you turned down before, don't. */
export function readAnswer(store: Store, listId: string, answer: string): { suggestions: Suggestion[]; unknown: number } {
  const json = findJson(answer) as Record<string, unknown> | unknown[];
  const rows = Array.isArray(json) ? json : typeof json.id === "string" ? [json] : (Object.values(json).find(Array.isArray) ?? [json]);
  const suggestions = new Map<string, Suggestion>();
  const add = (s: Suggestion) => suggestions.set(`${s.wordId}|${s.field}|${s.similar?.word.toLowerCase() ?? ""}`, s);
  let unknown = 0;
  for (const row of rows as unknown[]) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const w = typeof r.id === "string" && Object.hasOwn(store.words, r.id) ? store.words[r.id] : undefined;
    if (!w || w.listId !== listId) {
      unknown++;
      continue;
    }
    const mine = w.myPolish;
    const text = typeof r.polish === "string" ? onePolish(r.polish.replace(/\s+/g, " ").trim().slice(0, 200), w.headword) : "";
    if (text && text !== mine) add({ wordId: w.id, field: "polish", text, replaces: mine, accepted: !mine && !hasDeclined(w, "polish") });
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
      replaces: full ? { formality: now.formality!, attitude: now.attitude! } : undefined,
      accepted: !full && !hasDeclined(w, "tone"),
    });
  }
  return { suggestions: [...suggestions.values()], unknown };
}

/** The changes for the ticked suggestions. Unticked ones for empty fields are remembered, so those aren't asked for again. */
export function acceptedOps(store: Store, suggestions: Suggestion[], at: string): Op[] {
  const similar = new Map<string, SimilarWord[]>();
  for (const s of suggestions) {
    if (s.accepted && s.similar) similar.set(s.wordId, [...(similar.get(s.wordId) ?? []), s.similar]);
  }
  const ops = suggestions.flatMap((s): Op[] => {
    if (s.field === "similar") return []; // saved per word, below
    const w = store.words[s.wordId];
    if (!s.accepted || (s.field === "polish" && !s.text.trim())) {
      return w && isMissing(w, s.field) && !hasDeclined(w, s.field) ? [{ type: "declineAi", at, wordId: s.wordId, fields: [s.field] }] : [];
    }
    if (s.field === "tone") return s.tone ? [{ type: "setTone", at, wordId: s.wordId, tone: s.tone }] : [];
    return [{ type: "setPolish", at, wordId: s.wordId, text: s.text }];
  });
  for (const [wordId, extra] of similar) {
    const w = store.words[wordId];
    if (w) ops.push({ type: "setSimilar", at, wordId, similar: mergeSimilar(similarOf(w), extra) });
  }
  return ops;
}
