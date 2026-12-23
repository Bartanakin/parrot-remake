/** A saved word is one meaning (sense) of a Cambridge entry, like Cambridge's own word lists. */
export interface Pronunciation {
  ipa?: string;
  /** Absolute URL of the Cambridge mp3 recording. */
  audio?: string;
}

export interface AiContext {
  examples: string[];
  collocations: { phrase: string; example: string; polish?: string }[];
  prepositions: string[];
  nuance: string;
  polish: string[];
  /** How the Polish equivalents differ, and traps for Polish speakers. */
  polishNote?: string;
  /** Claude's suggestion; missing in answers from before the map existed. */
  tone?: Tone;
  similar?: SimilarWord[];
  generatedAt: string;
}

/** Both from -1 to 1. formality: vulgar → formal. attitude: offensive → admiring. */
export interface Tone {
  formality: number;
  attitude: number;
}

/** A word close in meaning, with its own place on the tone map. */
export interface SimilarWord extends Tone {
  word: string;
  /** How it differs from the saved word; may be empty in your own. */
  note: string;
  /** You added or corrected it, so it isn't shown as an AI suggestion. */
  mine?: boolean;
}

/** Your fields that make a word worth sending to an AI while they are empty. */
export type AiField = "polish" | "tone";

export interface Review {
  at: string;
  result: "known" | "notyet";
}

export interface Word {
  /** Cambridge sense id (data-wl-senseid), e.g. "ID_00026820_01". */
  id: string;
  headword: string;
  pos?: string;
  uk?: Pronunciation;
  us?: Pronunciation;
  guideword?: string;
  level?: string;
  definition: string;
  /** Grammar patterns Cambridge shows, e.g. "+ to infinitive". */
  grammar: string[];
  examples: string[];
  /** Suggestions from Cambridge English–Polish (often weak). */
  polish: string[];
  /** Your own Polish translation: the one the cards show first. */
  myPolish?: string;
  /** Your own clue, shown on the front of a flip card so you know which meaning is meant. */
  myHint?: string;
  /** Where you met the word: a situation, a sentence you heard, anything that helps it stick. */
  myContext?: string;
  /** Where you placed the word on the tone map. */
  myTone?: Tone;
  /** Similar words you accepted; without them, Claude's from `ai` are shown. */
  similar?: SimilarWord[];
  /** Fields where you turned the AI's suggestion down: they no longer count as missing. */
  declined?: AiField[];
  /** Cambridge's usage labels, e.g. "informal", "disapproving", "specialized (medical)". */
  labels?: string[];
  /** Your photos for this word. The images are separate files in Drive's app folder. */
  photos?: Photo[];
  url: string;
  listId: string;
  addedAt: string;
  updatedAt: string;
  learntAt?: string;
  reviews: Review[];
  ai?: AiContext;
}

export interface Photo {
  /** Google Drive file id of the image. */
  id: string;
  addedAt: string;
}

export interface WordList {
  id: string;
  name: string;
  createdAt: string;
}

/** A word jotted down to look up later (e.g. on the phone), before it becomes a real card. */
export interface ScratchItem {
  id: string;
  text: string;
  note?: string;
  addedAt: string;
  /** Found by an AI in a transcript; waits here until you pair it with Cambridge. */
  draft?: ScratchDraft;
}

/** What an AI prepared for a word before you matched it to a Cambridge meaning. */
export interface ScratchDraft {
  /** The meaning you meant, to pick the right definition by. */
  meaning: string;
  pos?: string;
  polish?: string;
  tone?: Tone;
  /** You moved it on the map yourself, so it counts more than Cambridge's labels. */
  placed?: boolean;
  similar?: SimilarWord[];
  /** What was happening where you met it, e.g. in the book. */
  context?: string;
  /** Why it needs a check, e.g. the transcript may have misheard it. */
  unsure?: string;
  /** Other forms to look up if Cambridge doesn't know this one. */
  lookup?: string[];
}

export interface Store {
  version: 1;
  updatedAt: string;
  lists: WordList[];
  words: Record<string, Word>;
  /** Missing in files written before the scratch list existed. */
  scratch?: Record<string, ScratchItem>;
}

/** What the extension scrapes from a Cambridge page, before it joins a list. */
export type WordDraft = Omit<Word, "listId" | "addedAt" | "updatedAt" | "learntAt" | "reviews" | "ai" | "myPolish" | "myHint" | "myContext" | "myTone" | "similar" | "declined" | "photos">;

/**
 * Every change is an operation. Devices queue operations and replay them on top of the
 * latest copy from Google Drive, so two devices editing at once rarely lose anything.
 */
export type Op =
  /** listId: put it in that list (if it has room); listName: that list, created if needed. */
  | { type: "addWord"; at: string; word: WordDraft; listName?: string; listId?: string }
  | { type: "moveWord"; at: string; wordId: string; listId?: string; listName?: string }
  | { type: "review"; at: string; wordId: string; result: "known" | "notyet" }
  | { type: "unlearn"; at: string; wordId: string }
  | { type: "deleteWord"; at: string; wordId: string }
  | { type: "setAi"; at: string; wordId: string; ai: AiContext }
  | { type: "setPolish"; at: string; wordId: string; text: string }
  | { type: "setHint"; at: string; wordId: string; text: string }
  | { type: "setContext"; at: string; wordId: string; text: string }
  /** null: forget your own placement. */
  | { type: "setTone"; at: string; wordId: string; tone: Tone | null }
  | { type: "setSimilar"; at: string; wordId: string; similar: SimilarWord[] }
  | { type: "declineAi"; at: string; wordId: string; fields: AiField[] }
  | { type: "addPhoto"; at: string; wordId: string; photo: Photo }
  | { type: "removePhoto"; at: string; wordId: string; photoId: string }
  | { type: "addScratch"; at: string; item: ScratchItem }
  | { type: "removeScratch"; at: string; id: string }
  /** An empty list. The id is made by the device, so replaying it adds nothing. */
  | { type: "addList"; at: string; listId: string; name: string }
  | { type: "renameList"; at: string; listId: string; name: string }
  /** Removes the list and every word in it (learnt ones too). */
  | { type: "deleteList"; at: string; listId: string };

export const LIST_LIMIT = 200;
export const DRIVE_FILE_NAME = "parrot-data.json";
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
