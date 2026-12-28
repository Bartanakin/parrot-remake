import type { Request, SaveResult } from "./messages.ts";

type Photos = { wordId: string; images: string[] };

interface Options {
  send<T>(req: Request): Promise<T>;
  /** How many photos of the word stay, not counting the new ones. */
  had?: number;
  /** Resolves when you look at the page again: you may still be typing your password in the sign-in tab. */
  back(): Promise<void>;
  pause?: number;
}

const rest = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * The answer, or nothing if the background script was stopped before it could give one. Firefox stops it after about 30 quiet
 * seconds, which a sign-in or a slow connection easily takes. Asking "still working?" now and then keeps it awake.
 */
export async function ask<T>(req: Request, { send, pause = 5000 }: Pick<Options, "send" | "pause">): Promise<T | undefined> {
  let answer: T | undefined;
  let over = false;
  const asked = send<T>(req).then((a) => void (answer = a), () => {}).finally(() => (over = true));
  while (!over) {
    await Promise.race([asked, rest(pause)]);
    if (over) break;
    if (await send<boolean>({ kind: "working" }).catch(() => false)) continue;
    // It may have finished just now, with the answer still on its way.
    await Promise.race([asked, rest(pause / 5)]);
    break;
  }
  return answer;
}

/**
 * Saves, even if Firefox puts the background script to sleep halfway: then what is left gets done.
 */
export async function patientSave(req: Extract<Request, { kind: "save" }>, { send, had = 0, back, pause }: Options): Promise<SaveResult> {
  const first = await ask<SaveResult>(req, { send, pause });
  if (first) return first;
  // The changes themselves wait in the browser's storage. Only the new photos exist nowhere else.
  let photos: Photos | undefined;
  for (let tries = 0; tries < 5; tries++) {
    await back();
    const result = await ask<SaveResult>({ kind: "finish", photos }, { send, pause });
    if (!result) {
      photos = undefined; // some may have arrived: count again
      continue;
    }
    if (!result.ok || photos || !req.photos) return result;
    const arrived = Math.max(0, (result.status.saved[req.photos.wordId]?.photos.length ?? 0) - had);
    const images = req.photos.images.slice(arrived);
    if (!images.length) return result;
    photos = { wordId: req.photos.wordId, images };
  }
  throw new Error("Firefox keeps stopping Parrot. Try again in a moment.");
}
