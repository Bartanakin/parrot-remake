import { deleteDriveFile, downloadPhoto, DriveAuthError, syncOps, uploadPhoto } from "../shared/drive.ts";
import { fromDataUrl, photoFileName, shrink, toDataUrl } from "../shared/image.ts";
import { similarOf } from "../shared/similar.ts";
import { applyOps, emptyStore, scratchItems, wordsInList } from "../shared/store.ts";
import { DRIVE_SCOPE, type Op, type Store } from "../shared/types.ts";
import type { PhotoResult, Request, SaveResult, Status } from "./messages.ts";
import { type Pass, readPass, tabSignIn } from "./signin.ts";

declare const __GOOGLE_CLIENT_ID__: string;

interface Local {
  token?: Pass;
  pending?: Op[];
  store?: Store;
  lastListId?: string;
}

const local = {
  get: () => browser.storage.local.get(["token", "pending", "store", "lastListId"]) as Promise<Local>,
  set: (v: Local) => browser.storage.local.set(v as Record<string, unknown>),
};

/** Firefox's own sign-in window. Firefox on Android doesn't have one. */
const { identity } = browser as { identity?: typeof browser.identity };
const RETURN_TO = identity?.getRedirectURL() ?? "https://parrot.bartanakin.workers.dev/firefox/signed-in";
const throughTab = identity
  ? undefined
  : tabSignIn({
      tabs: browser.tabs,
      returnTo: RETURN_TO,
      expected: {
        get: async () => (await browser.storage.local.get("signingIn")).signingIn as string | undefined,
        set: (signingIn) => (signingIn ? browser.storage.local.set({ signingIn }) : browser.storage.local.remove("signingIn")),
      },
      late: (token) => void local.set({ token }).then(() => flush(false)).catch(() => {}),
    });

async function authorize(interactive: boolean): Promise<string> {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", __GOOGLE_CLIENT_ID__);
  url.searchParams.set("response_type", "token");
  url.searchParams.set("redirect_uri", RETURN_TO);
  url.searchParams.set("scope", DRIVE_SCOPE);
  if (!interactive) url.searchParams.set("prompt", "none");
  const token = throughTab ? await throughTab(url, !interactive) : readPass(await identity!.launchWebAuthFlow({ url: url.href, interactive }));
  await local.set({ token });
  return token.value;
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
    saved: Object.fromEntries(words.map((w) => [w.id, { listId: w.listId, myPolish: w.myPolish, myHint: w.myHint, myContext: w.myContext, myTone: w.myTone, aiTone: w.ai?.tone, similar: similarOf(w), photos: w.photos ?? [] }])),
    drafts: scratchItems(store).filter((i) => i.draft),
    lastListId: store.lists.some((l) => l.id === lastListId) ? lastListId : store.lists.at(-1)?.id,
    wordCount: words.length,
    learntCount: words.filter((w) => w.learntAt).length,
    lists: store.lists.map((l) => ({ id: l.id, name: l.name, count: wordsInList(store, l.id).length })),
    redirectUrl: RETURN_TO,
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

const message = (e: unknown) => String((e as Error).message ?? e);

async function withToken<T>(fn: (token: string) => Promise<T>): Promise<T> {
  try {
    return await fn(await getToken(false));
  } catch (e) {
    if (!(e instanceof DriveAuthError)) throw e;
    await local.set({ token: undefined });
    return fn(await getToken(false));
  }
}

/** Uploads new pictures, then adds them to the word. Those that made it are kept if a later one fails. */
async function savePhotos({ wordId, images }: { wordId: string; images: string[] }) {
  try {
    for (const image of images) {
      const small = await shrink(fromDataUrl(image), "this picture");
      const id = await withToken((t) => uploadPhoto(t, small, photoFileName(wordId)));
      const at = new Date().toISOString();
      const { pending = [] } = await local.get();
      await local.set({ pending: [...pending, { type: "addPhoto", at, wordId, photo: { id, addedAt: at } }] });
    }
  } finally {
    await flush(false);
  }
}

/** Saves and sign-ins under way. A background script that was stopped and started again has none. */
let working = 0;

async function handle(req: Request): Promise<Status | SaveResult | PhotoResult | boolean> {
  if (req.kind === "working") return working > 0;
  if (req.kind === "status" || req.kind === "photo") return answer(req);
  working++;
  try {
    return await answer(req);
  } finally {
    working--;
  }
}

async function answer(req: Exclude<Request, { kind: "working" }>): Promise<Status | SaveResult | PhotoResult> {
  switch (req.kind) {
    case "finish":
      try {
        await flush(false);
        const photoError = req.photos?.images.length ? await savePhotos(req.photos).then(() => undefined, message) : undefined;
        return { ok: true, status: await status(), photoError };
      } catch (e) {
        const error = message(e);
        return { ok: false, error, status: await status(error) };
      }
    case "photo":
      try {
        return { url: await toDataUrl(await withToken((t) => downloadPhoto(t, req.id))) };
      } catch {
        return {};
      }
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
        const removed = req.ops.flatMap((op) => (op.type === "removePhoto" ? [op.photoId] : []));
        // Tidying up only: the word no longer shows these.
        if (removed.length) void withToken(async (t) => { for (const id of removed) await deleteDriveFile(t, id); }).catch((e) => console.warn("Parrot: could not delete photo files", e));
        const photoError = req.photos?.images.length ? await savePhotos(req.photos).then(() => undefined, message) : undefined;
        return { ok: true, status: await status(), photoError };
      } catch (e) {
        const error = message(e);
        return { ok: false, error, status: await status(error) };
      }
    }
  }
}

browser.runtime.onMessage.addListener((msg: unknown) => handle(msg as Request));
