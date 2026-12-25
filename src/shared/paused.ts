import type { Store } from "./types.ts";

/** A review as it stands: `index` is the card you are on, `known` how many moved to the learnt pile. */
export interface Quiz {
  /** The lists the words come from. */
  listIds?: string[];
  mode: string;
  queue: string[];
  index: number;
  known: number;
  revealed: boolean;
  answer?: string;
}

/** Opening a quiz and leaving at once isn't worth remembering, and shouldn't replace the one you paused. */
export const isStarted = (q: Quiz) => q.index > 0 || q.revealed;

/** The paused quiz, without cards that were deleted or learnt since (perhaps on another device). Undefined when none are left. */
export function resumeQuiz(q: Quiz, store: Store): Quiz | undefined {
  const left = q.queue.slice(q.index).filter((id) => store.words[id] && !store.words[id].learntAt);
  if (!left.length) return undefined;
  const queue = [...q.queue.slice(0, q.index), ...left];
  return left[0] === q.queue[q.index] ? { ...q, queue } : { ...q, queue, revealed: false, answer: undefined };
}

export function readQuiz(json: string | null): Quiz | undefined {
  try {
    const q = JSON.parse(json ?? "null") as Quiz | null;
    return q && Array.isArray(q.queue) && Number.isInteger(q.index) && q.index >= 0 ? q : undefined;
  } catch {
    return undefined;
  }
}
