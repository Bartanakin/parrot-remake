import { DRIVE_SCOPE } from "../shared/types.ts";

/** Google sign-in through Google Identity Services (token in the browser, no server). */

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
}
interface TokenClient {
  requestAccessToken(opts?: { prompt?: string }): void;
  callback: (r: TokenResponse) => void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(cfg: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }): TokenClient;
          revoke(token: string, done?: () => void): void;
        };
      };
    };
  }
}

export const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const KEY = "parrot.token";

function loadGis(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load Google sign-in (offline?)"));
    document.head.append(s);
  });
}

export function cachedToken(): string | undefined {
  const raw = localStorage.getItem(KEY);
  if (!raw) return undefined;
  const t = JSON.parse(raw) as { value: string; expiresAt: number };
  return t.expiresAt > Date.now() ? t.value : undefined;
}

export function hasSignedInBefore(): boolean {
  return localStorage.getItem(KEY) !== null;
}

let client: TokenClient | undefined;

/** prompt "" re-uses an earlier consent silently where Google allows; "consent" always asks. */
export async function requestToken(prompt: "" | "consent" = ""): Promise<string> {
  if (!CLIENT_ID) throw new Error("No Google client ID configured (see README).");
  await loadGis();
  return new Promise((resolve, reject) => {
    client ??= window.google!.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: () => {},
      error_callback: (e) => reject(new Error(e.message ?? e.type)),
    });
    client.callback = (r) => {
      if (!r.access_token) return reject(new Error(r.error ?? "Google sign-in failed"));
      const expiresAt = Date.now() + ((r.expires_in ?? 3600) - 60) * 1000;
      localStorage.setItem(KEY, JSON.stringify({ value: r.access_token, expiresAt }));
      resolve(r.access_token);
    };
    client.requestAccessToken({ prompt });
  });
}

export function signOut() {
  const raw = localStorage.getItem(KEY);
  if (raw) window.google?.accounts.oauth2.revoke(JSON.parse(raw).value);
  localStorage.removeItem(KEY);
}
