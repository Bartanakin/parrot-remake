import { DriveAuthError, syncOps } from "../shared/drive.ts";
import { applyOp, emptyStore } from "../shared/store.ts";
import type { Op, Store } from "../shared/types.ts";
import { cachedToken, hasSignedInBefore, requestToken, SignInNeededError } from "./auth.ts";

/**
 * The app works from a local copy so it runs offline. Changes are queued as operations
 * and replayed on the Google Drive copy at the next sync.
 */

const STORE_KEY = "parrot.store";
const PENDING_KEY = "parrot.pending";

export type SyncState = { kind: "idle" | "syncing" | "offline" | "signedOut" | "expired" | "error"; message?: string; at?: string };

/** Development only: #demo shows sample words and never touches your real data or Google Drive. */
export const demo = import.meta.env.DEV && location.hash === "#demo";

let store: Store = demo
  ? (await import("./demo.ts")).demoStore()
  : (JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") ?? emptyStore());
let pending: Op[] = demo ? [] : JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]");
let state: SyncState = { kind: hasSignedInBefore() ? "idle" : "signedOut" };
const listeners = new Set<() => void>();

export const getStore = () => store;
export const getPending = () => pending.length;
export const getSyncState = () => state;
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const notify = () => listeners.forEach((fn) => fn());

function persist() {
  if (demo) return;
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
  localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
}

export function commit(...ops: Op[]) {
  for (const op of ops) applyOp(store, op);
  pending.push(...ops);
  persist();
  notify();
  scheduleSync();
}

let timer: number | undefined;
function scheduleSync() {
  clearTimeout(timer);
  timer = window.setTimeout(() => void sync(), 2000);
}

let running: Promise<void> | undefined;

/** "auto": in the background. "click": the user pressed sync. "consent": first sign-in. */
export type SyncReason = "auto" | "click" | "consent";

export function sync(reason: SyncReason = "auto"): Promise<void> {
  running ??= doSync(reason).finally(() => (running = undefined));
  return running;
}

async function doSync(reason: SyncReason) {
  if (demo) return;
  if (!navigator.onLine) {
    state = { kind: "offline" };
    return notify();
  }
  let token = cachedToken();
  if (!token && reason !== "consent" && !hasSignedInBefore()) {
    state = { kind: "signedOut" };
    return notify();
  }
  // Google already refused to renew access in the background: wait for a click instead of asking again.
  if (!token && reason === "auto" && state.kind === "expired") return notify();
  state = { kind: "syncing" };
  notify();
  try {
    token ??= await requestToken(reason === "consent" ? "consent" : "");
    const sent = pending.slice();
    let fresh: Store;
    try {
      fresh = await syncOps(token, sent);
    } catch (e) {
      if (!(e instanceof DriveAuthError)) throw e;
      fresh = await syncOps(await requestToken(""), sent);
    }
    pending = pending.slice(sent.length);
    for (const op of pending) applyOp(fresh, op); // changes made while uploading
    store = fresh;
    persist();
    state = { kind: "idle", at: new Date().toISOString() };
  } catch (e) {
    const message = (e as Error).message;
    state =
      e instanceof SignInNeededError
        ? { kind: hasSignedInBefore() ? "expired" : "signedOut", message }
        : { kind: "error", message };
  }
  notify();
}

window.addEventListener("online", () => void sync());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void sync();
});
// Switching between windows doesn't change visibility, so also look for news from other devices here.
window.addEventListener("focus", () => {
  if (cachedToken()) void sync();
});

/** A Drive token for photo uploads and downloads; asks Google again if the old one expired. */
export async function driveToken(): Promise<string> {
  return cachedToken() ?? (await requestToken(""));
}
