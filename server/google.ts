import { DRIVE_SCOPE } from "../src/shared/types.ts";

/** Google sign-in for the online server. The client and its secret are the Worker's secrets, never in the repository. */
export interface GoogleClient {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
}

export interface GoogleSignIn {
  accessToken: string;
  /** When the access token ends (ms). */
  until: number;
  refreshToken?: string;
}

/** The user ended Parrot's access, or it ran out: only a new sign-in helps. */
export class GoogleEnded extends Error {}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const newVerifier = () => base64url(crypto.getRandomValues(new Uint8Array(48)));

export async function googleUrl(client: GoogleClient, redirect: string, state: string, verifier: string): Promise<string> {
  const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const query = new URLSearchParams({
    client_id: client.GOOGLE_CLIENT_ID,
    redirect_uri: redirect,
    response_type: "code",
    scope: DRIVE_SCOPE,
    state,
    code_challenge: base64url(new Uint8Array(challenge)),
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
}

async function askGoogle(client: GoogleClient, extra: Record<string, string>): Promise<GoogleSignIn & { scope: string }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: client.GOOGLE_CLIENT_ID, client_secret: client.GOOGLE_CLIENT_SECRET, ...extra }).toString(),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  if (body.error === "invalid_grant") throw new GoogleEnded("The Google sign-in has ended.");
  if (!res.ok || !body.access_token) throw new Error(`Google sign-in failed (${res.status}${body.error ? `, ${body.error}` : ""}).`);
  return { accessToken: body.access_token, until: Date.now() + (body.expires_in ?? 3600) * 1000, refreshToken: body.refresh_token, scope: body.scope ?? "" };
}

export const codeToSignIn = (client: GoogleClient, code: string, redirect: string, verifier: string) =>
  askGoogle(client, { grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier });

export const renew = (client: GoogleClient, refreshToken: string) => askGoogle(client, { grant_type: "refresh_token", refresh_token: refreshToken });
