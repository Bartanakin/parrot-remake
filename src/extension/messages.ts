import type { Op, ScratchItem, SimilarWord, Tone } from "../shared/types.ts";

export type Request =
  | { kind: "save"; ops: Op[] }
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
  saved: Record<string, { listId: string; myPolish?: string; myHint?: string; myContext?: string; myTone?: Tone; aiTone?: Tone; similar: SimilarWord[] }>;
  /** Words from transcripts that wait to be paired. */
  drafts: ScratchItem[];
  /** The list you last saved into. */
  lastListId?: string;
  redirectUrl: string;
  clientIdSet: boolean;
  error?: string;
}

export type SaveResult = { ok: true; status: Status } | { ok: false; error: string; status: Status };

export function send<T>(req: Request): Promise<T> {
  return browser.runtime.sendMessage(req) as Promise<T>;
}
