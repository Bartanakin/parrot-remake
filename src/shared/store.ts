import { clampTone } from "./tone.ts";
import { type AiField, LIST_LIMIT, type Op, type Store, type Word, type WordList } from "./types.ts";

export function emptyStore(): Store {
  return { version: 1, updatedAt: new Date(0).toISOString(), lists: [], words: {} };
}

export function wordsInList(store: Store, listId: string): Word[] {
  return Object.values(store.words).filter((w) => w.listId === listId);
}

function newListId(store: Store): string {
  let n = store.lists.length + 1;
  while (store.lists.some((l) => l.id === `list-${n}`)) n++;
  return `list-${n}`;
}

function createList(store: Store, name: string, at: string): WordList {
  const list = { id: newListId(store), name, createdAt: at };
  store.lists.push(list);
  return list;
}

/** A named list if asked for, else the newest list with room, else a fresh "List N". */
function pickList(store: Store, at: string, listName?: string, listId?: string): WordList {
  const chosen = listId ? store.lists.find((l) => l.id === listId) : undefined;
  if (chosen && wordsInList(store, chosen.id).length < LIST_LIMIT) return chosen;
  if (listName) {
    const named = store.lists.filter((l) => l.name === listName);
    const roomy = named.find((l) => wordsInList(store, l.id).length < LIST_LIMIT);
    if (roomy) return roomy;
    const name = named.length ? `${listName} (${named.length + 1})` : listName;
    return createList(store, name, at);
  }
  const last = store.lists[store.lists.length - 1];
  if (last && wordsInList(store, last.id).length < LIST_LIMIT) return last;
  return createList(store, `List ${store.lists.length + 1}`, at);
}

const normalise = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Saving a word ticks it off the scratch list. Drafts stay: they leave when you pair them, so what they hold isn't lost. */
function clearScratch(store: Store, headword: string) {
  if (!store.scratch) return;
  const key = normalise(headword);
  for (const item of Object.values(store.scratch)) if (!item.draft && normalise(item.text) === key) delete store.scratch[item.id];
}

export const scratchItems = (store: Store) =>
  Object.values(store.scratch ?? {}).sort((a, b) => b.addedAt.localeCompare(a.addedAt));

/** Filling a field in, or emptying it, yourself starts afresh: an earlier "no" to the AI is forgotten. */
function undecline(word: Word, field: AiField) {
  word.declined = word.declined?.filter((f) => f !== field);
  if (!word.declined?.length) delete word.declined;
}

/** Applies one operation in place. Operations are safe to replay. */
export function applyOp(store: Store, op: Op): void {
  const word = "wordId" in op ? store.words[op.wordId] : undefined;
  switch (op.type) {
    case "addWord": {
      clearScratch(store, op.word.headword);
      const existing = store.words[op.word.id];
      if (existing) {
        // Refresh dictionary data but keep progress and list.
        Object.assign(existing, op.word, { updatedAt: op.at });
        break;
      }
      const list = pickList(store, op.at, op.listName, op.listId);
      store.words[op.word.id] = {
        ...op.word,
        listId: list.id,
        addedAt: op.at,
        updatedAt: op.at,
        reviews: [],
      };
      break;
    }
    case "moveWord": {
      if (!word) break;
      const named = op.listName ? pickList(store, op.at, op.listName) : undefined;
      const target = named ?? store.lists.find((l) => l.id === op.listId);
      if (!target || word.listId === target.id) break;
      if (wordsInList(store, target.id).length >= LIST_LIMIT) break;
      word.listId = target.id;
      word.updatedAt = op.at;
      break;
    }
    case "review":
      if (!word) break;
      if (!word.reviews.some((r) => r.at === op.at)) word.reviews.push({ at: op.at, result: op.result });
      if (op.result === "known") word.learntAt ??= op.at;
      word.updatedAt = op.at;
      break;
    case "unlearn":
      if (!word) break;
      delete word.learntAt;
      word.updatedAt = op.at;
      break;
    case "deleteWord":
      delete store.words[op.wordId];
      break;
    case "setAi":
      if (!word) break;
      word.ai = op.ai;
      word.updatedAt = op.at;
      break;
    case "setPolish":
      if (!word) break;
      if (op.text.trim()) word.myPolish = op.text.trim();
      else delete word.myPolish;
      undecline(word, "polish");
      word.updatedAt = op.at;
      break;
    case "setContext":
      if (!word) break;
      if (op.text.trim()) word.myContext = op.text.trim();
      else delete word.myContext;
      word.updatedAt = op.at;
      break;
    case "setTone":
      if (!word) break;
      if (op.tone) word.myTone = { formality: clampTone(op.tone.formality), attitude: clampTone(op.tone.attitude) };
      else delete word.myTone;
      undecline(word, "tone");
      word.updatedAt = op.at;
      break;
    case "setSimilar":
      if (!word) break;
      word.similar = op.similar;
      word.updatedAt = op.at;
      break;
    case "declineAi":
      if (!word) break;
      word.declined = [...new Set([...(word.declined ?? []), ...op.fields])];
      word.updatedAt = op.at;
      break;
    case "addPhoto":
      if (!word) break;
      word.photos ??= [];
      if (!word.photos.some((p) => p.id === op.photo.id)) word.photos.push(op.photo);
      word.updatedAt = op.at;
      break;
    case "removePhoto":
      if (!word?.photos) break;
      word.photos = word.photos.filter((p) => p.id !== op.photoId);
      if (!word.photos.length) delete word.photos;
      word.updatedAt = op.at;
      break;
    case "addScratch":
      store.scratch ??= {};
      if (op.item.text.trim()) store.scratch[op.item.id] = { ...op.item, text: op.item.text.trim() };
      break;
    case "removeScratch":
      if (store.scratch) delete store.scratch[op.id];
      break;
    case "setHint":
      if (!word) break;
      if (op.text.trim()) word.myHint = op.text.trim();
      else delete word.myHint;
      word.updatedAt = op.at;
      break;
    case "addList":
      if (!store.lists.some((l) => l.id === op.listId)) store.lists.push({ id: op.listId, name: op.name, createdAt: op.at });
      break;
    case "deleteList":
      store.lists = store.lists.filter((l) => l.id !== op.listId);
      for (const w of Object.values(store.words)) if (w.listId === op.listId) delete store.words[w.id];
      break;
    case "renameList": {
      const list = store.lists.find((l) => l.id === op.listId);
      if (list) list.name = op.name;
      break;
    }
  }
  if (op.at > store.updatedAt) store.updatedAt = op.at;
}

export function applyOps(store: Store, ops: Op[]): Store {
  for (const op of ops) applyOp(store, op);
  return store;
}

export function activeWords(store: Store, listId?: string): Word[] {
  return Object.values(store.words).filter((w) => !w.learntAt && (!listId || w.listId === listId));
}

export function learntWords(store: Store): Word[] {
  return Object.values(store.words)
    .filter((w) => w.learntAt)
    .sort((a, b) => (b.learntAt ?? "").localeCompare(a.learntAt ?? ""));
}

export function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
