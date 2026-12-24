import { toneText } from "../shared/tone.ts";
import type { SimilarWord, Tone } from "../shared/types.ts";

/** What Claude suggests for one word. */
export interface Suggested {
  word: string;
  meaning: string;
  polish?: string;
  formality?: number;
  attitude?: number;
  similar?: SimilarWord[];
  /** Why the user should look at this one. */
  unsure?: string;
}

/** What the user made of it. */
export interface Choice {
  polish?: string;
  polishOn: boolean;
  tone?: Tone;
  toneOn: boolean;
  similar: (SimilarWord & { on: boolean })[];
}

const numbers = (t: Tone) => `${toneText(t)} (${Number(t.formality.toFixed(2))}, ${Number(t.attitude.toFixed(2))})`;

/** The message the user sends back: only what differs from the suggestions, one line per word. */
export function choicesText(list: string, words: Suggested[], choices: Choice[]): string {
  const lines = words.flatMap((w, i) => {
    const c = choices[i];
    const parts: string[] = [];
    if (!c.polishOn) {
      if (w.polish) parts.push("no Polish");
    } else if (c.polish !== w.polish) parts.push(`Polish: ${c.polish}`);
    if (!c.toneOn) {
      if (w.formality !== undefined) parts.push("no tone");
    } else if (c.tone!.formality !== w.formality || c.tone!.attitude !== w.attitude) parts.push(`tone: ${numbers(c.tone!)}`);
    const out = c.similar.filter((s) => !s.on && !s.mine).map((s) => s.word);
    if (out.length) parts.push(`without similar: ${out.join(", ")}`);
    for (const s of c.similar) if (s.on && s.mine) parts.push(`my similar word: ${s.word}, ${numbers(s)}${s.note ? `, “${s.note}”` : ""}`);
    return parts.length ? [`${i + 1}. ${w.word}: ${parts.join("; ")}`] : [];
  });
  return `Save the suggestions for ${list} to Parrot${lines.length ? ", with these changes:" : " as they are."}${lines.map((l) => `\n${l}`).join("")}`;
}
