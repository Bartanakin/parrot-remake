import { msg, tr } from "./i18n.ts";
import type { Tone, Word } from "./types.ts";

/**
 * Where a word sits on two scales, each from -1 to 1:
 * formality (vulgar → formal) and attitude (offensive → admiring).
 */
export const FORMALITY = [msg("Vulgar"), msg("Informal"), msg("Casual"), msg("Standard"), msg("Formal")];
export const ATTITUDE = [msg("Offensive"), msg("Disapproving"), msg("Neutral"), msg("Approving"), msg("Admiring")];

/** The middle of each named area: -0.8, -0.4, 0, 0.4, 0.8. */
export const levelCentre = (i: number) => (i - 2) * 0.4;
/**
 * The areas meet at -0.6, -0.2, 0.2 and 0.6; a value on the line belongs to the higher one (0.6 is Formal).
 * The tiny extra is needed because 0.6 / 0.4 comes out just under 1.5 in floating point.
 */
export const levelOf = (v: number) => Math.max(0, Math.min(4, Math.round(v / 0.4 + 1e-9) + 2));

/** The same limits in words, for AI. */
export const FORMALITY_RANGES = "below -0.6 vulgar; -0.6 to -0.2 informal; -0.2 to 0.2 casual; 0.2 to 0.6 standard; 0.6 and above formal";
export const ATTITUDE_RANGES = "below -0.6 offensive; -0.6 to -0.2 disapproving; -0.2 to 0.2 neutral; 0.2 to 0.6 approving; 0.6 and above admiring";
export const clampTone = (v: number) => Math.max(-1, Math.min(1, v));

/** Reads Cambridge's usage labels. Most words have none, and many cover one scale only. */
export function toneFromLabels(labels: string[] = []): Partial<Tone> {
  const all = labels.join(" | ").toLowerCase();
  const tone: Partial<Tone> = {};
  if (/very informal|slang/.test(all)) tone.formality = -0.6;
  else if (/informal/.test(all)) tone.formality = -0.4;
  else if (/\bformal|literary|speciali[sz]ed/.test(all)) tone.formality = 0.8;
  if (/offensive/.test(all)) tone.attitude = -0.8;
  else if (/disapproving/.test(all)) tone.attitude = -0.4;
  else if (/\bapproving/.test(all)) tone.attitude = 0.4;
  return tone;
}

export type ToneSource = "you" | "Cambridge" | "Claude";
export interface ToneInfo {
  formality?: number;
  attitude?: number;
  /** Who each known scale comes from. */
  sources: { formality?: ToneSource; attitude?: ToneSource };
}

/** Your choice wins, then Cambridge's label, then Claude's suggestion, for each scale separately. */
export function toneOf(w: Pick<Word, "myTone" | "labels" | "ai">): ToneInfo {
  if (w.myTone) return { ...w.myTone, sources: { formality: "you", attitude: "you" } };
  const cambridge = toneFromLabels(w.labels);
  const info: ToneInfo = { sources: {} };
  for (const axis of ["formality", "attitude"] as const) {
    if (cambridge[axis] !== undefined) {
      info[axis] = cambridge[axis];
      info.sources[axis] = "Cambridge";
    } else if (w.ai?.tone && Number.isFinite(w.ai.tone[axis])) {
      info[axis] = clampTone(w.ai.tone[axis]);
      info.sources[axis] = "Claude";
    }
  }
  return info;
}

export const isPlaced = (t: Partial<Tone>) => t.formality !== undefined || t.attitude !== undefined;

/** "Informal · Disapproving", leaving out what isn't known. */
export function toneText(t: Partial<Tone>): string {
  return [
    t.formality !== undefined && tr(FORMALITY[levelOf(t.formality)]),
    t.attitude !== undefined && tr(ATTITUDE[levelOf(t.attitude)]),
  ]
    .filter(Boolean)
    .join(" · ");
}

const BROWN = [156, 92, 36];
const BLUE = [47, 111, 196];
const GREEN = [47, 158, 91];
const RED = [208, 47, 47];
const GREY = [140, 146, 142];

/** The colour at a point of the map: grey in the middle, stronger towards the edges. */
export function toneColour(t: Partial<Tone>): string {
  const f = t.formality ?? 0;
  const a = t.attitude ?? 0;
  const [af, aa] = [Math.abs(f), Math.abs(a)];
  const strength = Math.min(1, Math.max(af, aa) * 1.4);
  const side = f < 0 ? BROWN : BLUE;
  const updown = a < 0 ? RED : GREEN;
  const mix = GREY.map((g, i) => {
    const c = af + aa ? (side[i] * af + updown[i] * aa) / (af + aa) : g;
    return Math.round(g + (c - g) * strength);
  });
  return `rgb(${mix.join(", ")})`;
}
