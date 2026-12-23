import { DriveAuthError, syncOps } from "../shared/drive.ts";
import { similarOf } from "../shared/similar.ts";
import { applyOps, emptyStore, scratchItems, wordsInList } from "../shared/store.ts";
import { DRIVE_SCOPE, type Op, type Store } from "../shared/types.ts";
import type { Request, SaveResult, Status } from "./messages.ts";

declare const __GOOGLE_CLIENT_ID__: string;

interface Local {
  token?: { value: string; expiresAt: number };
  pending?: Op[];
  store?: Store;
  lastListId?: string;
}

const local = {
  get: () => browser.storage.local.get(["token", "pending", "store", "lastListId"]) as Promise<Local>,
  set: (v: Local) => browser.storage.local.set(v as Record<string, unknown>),
};

async function authorize(interactive: boolean): Promise<string> {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", __GOOGLE_CLIENT_ID__);
  url.searchParams.set("response_type", "token");
  url.searchParams.set("redirect_uri", browser.identity.getRedirectURL());
  url.searchParams.set("scope", DRIVE_SCOPE);
  if (!interactive) url.searchParams.set("prompt", "none");
  const redirect = await browser.identity.launchWebAuthFlow({ url: url.href, interactive });
  const params = new URLSearchParams(new URL(redirect).hash.slice(1));
  const value = params.get("access_token");
  if (!value) throw new Error(params.get("error") ?? "Google sign-in failed");
  const expiresAt = Date.now() + (Number(params.get("expires_in") ?? 3600) - 60) * 1000;
  await local.set({ token: { value, expiresAt } });
  return value;
}

async function getToken(interactive: boolean): Promise<string> {
  const { token } = await local.get();
  if (token && token.expiresAt > Date.now()) return token.value;
  try {
    return await authorize(false);
  } catch (e) {
    if (!interactive) throw e;
    return authorize(true);
  }
}

async function status(error?: string): Promise<Status> {
  const { token, pending = [], store: synced = emptyStore(), lastListId } = await local.get();
  // Show changes still waiting for Google Drive as if they were already there.
  const store = applyOps(structuredClone(synced), pending);
  const words = Object.values(store.words);
  const pendingIds = pending.flatMap((op) => (op.type === "addWord" ? [op.word.id] : []));
  return {
    signedIn: !!token && token.expiresAt > Date.now(),
    pending: pending.length,
    savedIds: [...new Set([...words.map((w) => w.id), ...pendingIds])],
    saved: Object.fromEntries(words.map((w) => [w.id, { listId: w.listId, myPolish: w.myPolish, myHint: w.myHint, myContext: w.myContext, myTone: w.myTone, aiTone: w.ai?.tone, similar: similarOf(w) }])),
    drafts: scratchItems(store).filter((i) => i.draft),
    lastListId: store.lists.some((l) => l.id === lastListId) ? lastListId : store.lists.at(-1)?.id,
    wordCount: words.length,
    learntCount: words.filter((w) => w.learntAt).length,
    lists: store.lists.map((l) => ({ id: l.id, name: l.name, count: wordsInList(store, l.id).length })),
    redirectUrl: browser.identity.getRedirectURL(),
    clientIdSet: !!__GOOGLE_CLIENT_ID__,
    error,
  };
}

let syncing: Promise<void> = Promise.resolve();

/** Pending operations stay in local storage until Google Drive has them. */
function flush(interactive: boolean): Promise<void> {
  syncing = syncing.catch(() => {}).then(async () => {
    const { pending = [] } = await local.get();
    let token = await getToken(interactive);
    let store: Store;
    try {
      store = await syncOps(token, pending);
    } catch (e) {
      if (!(e instanceof DriveAuthError)) throw e;
      await local.set({ token: undefined });
      token = await getToken(interactive);
      store = await syncOps(token, pending);
    }
    // Keep anything queued while we were uploading.
    const { pending: now = [] } = await local.get();
    await local.set({ store, pending: now.slice(pending.length) });
  });
  return syncing;
}

async function handle(req: Request): Promise<Status | SaveResult> {
  switch (req.kind) {
    case "status":
      return status();
    case "refresh":
      try {
        await flush(false);
        return status();
      } catch (e) {
        return status(String((e as Error).message ?? e));
      }
    case "signIn":
      try {
        await getToken(true);
        await flush(false);
        return status();
      } catch (e) {
        return status(String((e as Error).message ?? e));
      }
    case "signOut":
      await local.set({ token: undefined });
      return status();
    case "save": {
      const { pending = [] } = await local.get();
      const chosen = req.ops.find((op) => (op.type === "addWord" && op.listId) || op.type === "moveWord");
      const lastListId = chosen && "listId" in chosen ? chosen.listId : undefined;
      await local.set({ pending: [...pending, ...req.ops], ...(lastListId ? { lastListId } : {}) });
      try {
        await flush(true);
        return { ok: true, status: await status() };
      } catch (e) {
        const error = String((e as Error).message ?? e);
        return { ok: false, error, status: await status(error) };
      }
    }
  }
}

browser.runtime.onMessage.addListener((msg: unknown) => handle(msg as Request));
