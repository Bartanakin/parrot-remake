/**
 * Google sign-in through an ordinary tab, for Firefox on Android, which has no `identity.launchWebAuthFlow`.
 * Google sends the tab to a page of Parrot's with the pass after the "#", a part of the address that never reaches the server.
 * Parrot reads it there and closes the tab.
 */
export interface Pass {
  value: string;
  expiresAt: number;
}

/** The pass in the address Google came back to. */
export function readPass(address: string, now = Date.now()): Pass {
  const params = new URLSearchParams(new URL(address).hash.slice(1));
  const value = params.get("access_token");
  if (!value) throw new Error(params.get("error") ?? "Google sign-in failed");
  return { value, expiresAt: now + (Number(params.get("expires_in") ?? 3600) - 60) * 1000 };
}

interface Options {
  tabs: Pick<typeof browser.tabs, "create" | "remove" | "update" | "query" | "onUpdated" | "onRemoved">;
  /** The page Google comes back to. */
  returnTo: string;
  /** The sign-in under way. It is kept outside memory, because Firefox may stop the extension while you type your password. */
  expected: { get(): Promise<string | undefined>; set(state: string | undefined): Promise<void> };
  /** A sign-in that ended after such a stop, when nobody waits for it any more. */
  late(pass: Pass): void;
  patience?: { asking: number; quiet: number };
}

export function tabSignIn({ tabs, returnTo, expected, late, patience = { asking: 5 * 60_000, quiet: 20_000 } }: Options) {
  let waiting: { tabId?: number; done(pass: Pass): void; failed(e: Error): void } | undefined;

  tabs.onUpdated.addListener(async (tabId, change) => {
    if (change.url?.split("#")[0] !== returnTo) return;
    const state = await expected.get();
    // Only an answer to our own question counts, so no other page can hand Parrot somebody else's pass.
    if (!state || new URLSearchParams(new URL(change.url).hash.slice(1)).get("state") !== state) return;
    await expected.set(undefined);
    const asked = waiting;
    waiting = undefined;
    try {
      const pass = readPass(change.url);
      if (asked) asked.done(pass);
      else late(pass);
    } catch (e) {
      asked?.failed(e as Error);
    }
    await tabs.remove(tabId).catch(() => {});
  });
  tabs.onRemoved.addListener((tabId) => {
    if (waiting?.tabId === tabId) waiting.failed(new Error("The Google sign-in was closed before it finished"));
  });

  /** quiet: in a tab behind the page, for renewing a pass without asking anything. */
  return async function signIn(google: URL, quiet: boolean): Promise<Pass> {
    const state = crypto.randomUUID();
    google.searchParams.set("redirect_uri", returnTo);
    google.searchParams.set("state", state);
    await expected.set(state);
    const [before] = await tabs.query({ active: true, currentWindow: true }).catch(() => []);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tabId: number | undefined;
    try {
      return await new Promise<Pass>((done, failed) => {
        const mine: NonNullable<typeof waiting> = { done, failed };
        waiting = mine;
        timer = setTimeout(() => failed(new Error("Google didn't answer in time")), quiet ? patience.quiet : patience.asking);
        tabs.create({ url: google.href, active: !quiet }).then((tab) => (tabId = mine.tabId = tab.id), failed);
      });
    } catch (e) {
      waiting = undefined;
      if (tabId !== undefined) await tabs.remove(tabId).catch(() => {});
      throw e;
    } finally {
      clearTimeout(timer);
      if (!quiet && before?.id !== undefined) await tabs.update(before.id, { active: true }).catch(() => {});
    }
  };
}
