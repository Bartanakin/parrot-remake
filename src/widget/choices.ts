import { sameWord } from "../shared/similar.ts";
import { toneText } from "../shared/tone.ts";
import type { ScratchDraft, ScratchItem, SimilarWord, Tone } from "../shared/types.ts";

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

/** A word found in a transcript, before it goes to the scratch list. */
export interface Draft extends Suggested {
  pos?: string;
  context?: string;
  /** What the user wrote when they jotted it down. Only Parrot shows it. */
  note?: string;
  /** What may help the user remember where they met it. */
  clue?: string;
  /** The meaning already saved in Parrot. Such a word starts unticked. */
  known?: string;
  /** The user's own tick, when the table is shown again after their comments. */
  on?: boolean;
}

export const startsOn = (w: Draft) => w.on ?? !w.known;

/** What the user made of it. */
export interface Choice {
  /** Only for drafts; note and pos only in Parrot itself. */
  draft?: { on: boolean; word: string; meaning: string; context: string; comment: string; note?: string; pos?: string };
  polish?: string;
  polishOn: boolean;
  tone?: Tone;
  toneOn: boolean;
  similar: (SimilarWord & { on: boolean })[];
}

const numbers = (t: Tone) => `${toneText(t)} (${Number(t.formality.toFixed(2))}, ${Number(t.attitude.toFixed(2))})`;

/** What the user changed about the draft itself. */
function draftParts(w: Draft, d: NonNullable<Choice["draft"]>): string[] {
  const parts: string[] = [];
  if (d.on && !startsOn(w)) parts.push(w.known ? "add it, it's another meaning" : "add it");
  if (d.word !== w.word) parts.push(`word: ${d.word}`);
  if (d.meaning !== w.meaning) parts.push(`meaning: ${d.meaning}`);
  if (d.context !== (w.context ?? "")) parts.push(d.context ? `context: ${d.context}` : "no context");
  return parts;
}

/** A comment asks for a correction, so nothing may be added until the user has seen the result. */
export const hasComments = (choices: Choice[]) => choices.some((c) => c.draft?.comment);

/** The message the user sends back: only what differs from the suggestions, one line per word. */
export function choicesText(name: string, words: Suggested[], choices: Choice[], saved = false): string {
  const drafts = choices.some((c) => c.draft);
  const lines = words.flatMap((w, i) => {
    const c = choices[i];
    const parts: string[] = [];
    const comment = c.draft?.comment ? [`comment: ${c.draft.comment}`] : [];
    if (c.draft && !c.draft.on) {
      const out = [...(startsOn(w) ? ["leave it out"] : []), ...comment];
      return out.length ? [`${i + 1}. ${w.word}: ${out.join("; ")}`] : [];
    }
    if (c.draft) parts.push(...draftParts(w, c.draft));
    if (!c.polishOn) {
      if (w.polish) parts.push("no Polish");
    } else if (c.polish !== w.polish) parts.push(`Polish: ${c.polish}`);
    if (!c.toneOn) {
      if (w.formality !== undefined) parts.push("no tone");
    } else if (c.tone!.formality !== w.formality || c.tone!.attitude !== w.attitude) parts.push(`tone: ${numbers(c.tone!)}`);
    const suggested = (s: SimilarWord) => (w.similar ?? []).some((x) => x.word === s.word && x.note === s.note && x.formality === s.formality && x.attitude === s.attitude);
    const out = (w.similar ?? []).filter((x) => !c.similar.some((s) => s.on && s.word === x.word)).map((x) => x.word);
    if (out.length) parts.push(`without similar: ${out.join(", ")}`);
    for (const s of c.similar) if (s.on && !suggested(s)) parts.push(`my similar word: ${s.word}, ${numbers(s)}${s.note ? `, “${s.note}”` : ""}`);
    parts.push(...comment);
    return parts.length ? [`${i + 1}. ${w.word}: ${parts.join("; ")}`] : [];
  });
  const list = lines.map((l) => `\n${l}`).join("");
  if (saved) {
    if (hasComments(choices)) return `Correct the words from ${name} on my Parrot scratch list using my comments, then show me the table again:${list}`;
    return lines.length ? `Correct the words from ${name} on my Parrot scratch list:${list}` : `The words from ${name} are fine as they are. Keep them on my Parrot scratch list.`;
  }
  if (hasComments(choices)) return `Don't add anything to Parrot yet. Correct the words from ${name} using my comments, then show me the table again:${list}`;
  const what = drafts ? `Add the words from ${name} to my Parrot scratch list` : `Save the suggestions for ${name} to Parrot`;
  return `${what}${lines.length ? ", with these changes:" : " as they are."}${list}`;
}

/** The word on the scratch list as the user left it on Parrot's Edit screen. Without a meaning it is still a plain note. */
export function editedItem(item: ScratchItem, c: Choice): ScratchItem {
  const { word, meaning, note, pos, context } = c.draft!;
  const before = item.draft;
  const similar = c.similar.filter((s) => s.on && !sameWord(s.word, word)).map(({ on: _, ...s }): SimilarWord => s);
  const tone = c.toneOn ? c.tone : undefined;
  const moved = tone && (tone.formality !== before?.tone?.formality || tone.attitude !== before?.tone?.attitude);
  const draft: ScratchDraft = {
    meaning,
    ...(pos && { pos }),
    ...(c.polishOn && c.polish && { polish: c.polish }),
    ...(tone && { tone }),
    ...(tone && (moved || before?.placed) && { placed: true }),
    ...(similar.length && { similar }),
    ...(context && { context }),
    // Once the user has corrected the meaning, the doubt about it is gone.
    ...(before?.unsure && meaning === before.meaning && { unsure: before.unsure }),
    ...(before?.lookup && { lookup: before.lookup }),
  };
  return { id: item.id, text: word, ...(note && { note }), addedAt: item.addedAt, ...(meaning && { draft }) };
}
