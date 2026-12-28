import type { Op, Photo, ScratchItem, SimilarWord, Tone } from "../shared/types.ts";

export type Request =
  /** photos: new pictures for a word, as data URLs. */
  | { kind: "save"; ops: Op[]; photos?: { wordId: string; images: string[] } }
  /** Is a save or a sign-in under way? Asking also keeps the background script awake. Answers true or false. */
  | { kind: "working" }
  /** Finishes a save that was cut short, without asking you to sign in. photos: those that are still missing. */
  | { kind: "finish"; photos?: { wordId: string; images: string[] } }
  | { kind: "photo"; id: string }
  | { kind: "status" }
  /** Fetches the latest from Google Drive, without asking you to sign in. */
  | { kind: "refresh" }
  | { kind: "signIn" }
  | { kind: "signOut" };

export interface Status {
  signedIn: boolean;
  pending: number;
  savedIds: string[];
  wordCount: number;
  learntCount: number;
  lists: { id: string; name: string; count: number }[];
  /** Details of saved words, to fill in the save form. */
  saved: Record<string, { listId: string; myPolish?: string; myHint?: string; myContext?: string; myTone?: Tone; aiTone?: Tone; similar: SimilarWord[]; photos: Photo[] }>;
  /** Words from transcripts that wait to be paired. */
  drafts: ScratchItem[];
  /** The list you last saved into. */
  lastListId?: string;
  redirectUrl: string;
  clientIdSet: boolean;
  error?: string;
}

/** A photo from Google Drive as a data URL; nothing if it couldn't be loaded. */
export type PhotoResult = { url?: string };

/** photoError: the word is saved, but not all of its photos. */
export type SaveResult = { ok: true; status: Status; photoError?: string } | { ok: false; error: string; status: Status };

export function send<T>(req: Request): Promise<T> {
  return browser.runtime.sendMessage(req) as Promise<T>;
}
