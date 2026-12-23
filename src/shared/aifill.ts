import { clampTone, toneOf } from "./tone.ts";
import type { Op, Store, Tone, Word } from "./types.ts";

/**
 * Filling in your own fields with help from any AI: a text to give it, and a reader for its answer.
 * Nothing is saved from here: the app shows the suggestions first.
 */

export const BATCH = 50;

export const hasFullTone = (w: Word) => {
  const t = toneOf(w);
  return t.formality !== undefined && t.attitude !== undefined;
};
/** Words where your Polish, your hint or the tone is still missing. */
export const hasGaps = (w: Word) => !w.myPolish || !w.myHint || !hasFullTone(w);

const INSTRUCTIONS = `I'm a Polish speaker learning English, and these are words from my vocabulary app. Please suggest values for my custom fields.

Each word is ONE specific meaning: the one in "definition". Ignore the word's other meanings.

Fields to suggest:
- "polish": a natural Polish translation of exactly this meaning, 1-3 equivalents separated by commas. "cambridge_polish" is often weak, so don't rely on it.
- "hint": a short English clue (1-5 words) shown on the front of my flash card, so I know which meaning is being asked for. It must not contain the word itself, its definition or its Polish translation. Example: for "bank" beside a river, "geography".
- "formality": a number from -1 to 1. -0.8 vulgar, -0.4 informal (not for formal writing), 0 casual (everyday, like most phrasal verbs), 0.4 standard (a bit stilted in casual talk, like "continue"), 0.8 formal or specialised.
- "attitude": a number from -1 to 1. -0.8 offensive, -0.4 disapproving, 0 neutral, 0.4 approving, 0.8 admiring. Most words are 0.
Values in between are fine for the two numbers. They must agree with "cambridge_labels" when there are any.

"current" shows what I already have. Leave those fields out unless mine is clearly wrong.

Answer with ONLY a JSON array, one object per word, copying "id" exactly:
[{"id": "...", "polish": "...", "hint": "...", "formality": 0, "attitude": 0}]`;

/** The text to paste into an AI chat, or to save as a file for an AI agent. Personal notes and photos stay out of it. */
export function exportForAi(words: Word[]): string {
  const rows = words.map((w) => {
    const current: Record<string, unknown> = {};
    if (w.myPolish) current.polish = w.myPolish;
    if (w.myHint) current.hint = w.myHint;
    if (hasFullTone(w)) {
      const t = toneOf(w);
      current.formality = Number(t.formality!.toFixed(2));
      current.attitude = Number(t.attitude!.toFixed(2));
    }
    return JSON.stringify({
      id: w.id,
      word: w.headword,
      pos: w.pos,
      topic: w.guideword,
      definition: w.definition,
      examples: w.examples.length ? w.examples.slice(0, 2) : undefined,
      cambridge_labels: w.labels?.length ? w.labels : undefined,
      cambridge_polish: w.polish.length ? w.polish : undefined,
      current: Object.keys(current).length ? current : undefined,
    });
  });
  return `${INSTRUCTIONS}\n\nWords (${words.length}):\n[\n${rows.join(",\n")}\n]\n`;
}

export interface Suggestion {
  wordId: string;
  field: "polish" | "hint" | "tone";
  /** For polish and hint; you can edit it before saving. */
  text: string;
  tone?: Tone;
  /** What you have now, if the suggestion would replace it. */
  replaces?: string | Tone;
  accepted: boolean;
}

/** Finds the JSON in an answer, also when there is chat text or a code block around it. */
function findJson(answer: string): unknown {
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
  throw new Error("Couldn't find complete JSON in this answer. It may have been cut off: ask the AI to send only the JSON array again, or use fewer words at a time.");
}

/** Reads the AI's answer. Suggestions for empty fields start ticked; replacements of your own text don't. */
export function readAnswer(store: Store, listId: string, answer: string): { suggestions: Suggestion[]; unknown: number } {
  const json = findJson(answer) as Record<string, unknown> | unknown[];
  const rows = Array.isArray(json) ? json : (Object.values(json).find(Array.isArray) ?? [json]);
  const suggestions = new Map<string, Suggestion>();
  const add = (s: Suggestion) => suggestions.set(`${s.wordId}|${s.field}`, s);
  let unknown = 0;
  for (const row of rows as unknown[]) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const w = typeof r.id === "string" && Object.hasOwn(store.words, r.id) ? store.words[r.id] : undefined;
    if (!w || w.listId !== listId) {
      unknown++;
      continue;
    }
    for (const [field, mine] of [["polish", w.myPolish], ["hint", w.myHint]] as const) {
      const text = typeof r[field] === "string" ? (r[field] as string).replace(/\s+/g, " ").trim().slice(0, 200) : "";
      if (text && text !== mine) add({ wordId: w.id, field, text, replaces: mine, accepted: !mine });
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
      accepted: !full,
    });
  }
  return { suggestions: [...suggestions.values()], unknown };
}

/** The changes for the ticked suggestions. */
export function acceptedOps(suggestions: Suggestion[], at: string): Op[] {
  return suggestions.flatMap((s): Op[] => {
    if (!s.accepted) return [];
    if (s.field === "tone") return s.tone ? [{ type: "setTone", at, wordId: s.wordId, tone: s.tone }] : [];
    if (!s.text.trim()) return [];
    return [{ type: s.field === "polish" ? "setPolish" : "setHint", at, wordId: s.wordId, text: s.text }];
  });
}
