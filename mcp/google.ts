import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DRIVE_SCOPE } from "../src/shared/types.ts";

/**
 * Google sign-in for the MCP server. Its two files stay in your user folder, outside this public repository:
 * google-client.json is the file Google Cloud gives you for a "Desktop app" client, google-token.json is your sign-in.
 */
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

export const configFolder = () => process.env.PARROT_CONFIG ?? join(homedir(), ".parrot");
export const clientFile = () => join(configFolder(), "google-client.json");
export const tokenFile = () => join(configFolder(), "google-token.json");

export const SIGN_IN = "Run `npm run mcp:signin` in the Parrot folder to sign in to Google.";
/** The user has to do something; the message says what. */
export class SignInError extends Error {}

interface Client {
  client_id: string;
  client_secret?: string;
}

export function readClient(): Client {
  if (!existsSync(clientFile())) throw new SignInError(`There is no ${clientFile()}. README.md, "MCP server", says how to get it.`);
  let installed: Partial<Client> | undefined;
  try {
    installed = (JSON.parse(readFileSync(clientFile(), "utf8")) as { installed?: Partial<Client> }).installed;
  } catch {
    // reported below, without quoting the file
  }
  if (!installed?.client_id) throw new SignInError(`${clientFile()} isn't the JSON file of a client of type "Desktop app".`);
  return { client_id: installed.client_id, client_secret: installed.client_secret };
}

export const newVerifier = () => randomBytes(48).toString("base64url");

export function signInUrl(client: Client, redirect: string, state: string, verifier: string): string {
  const query = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: redirect,
    response_type: "code",
    scope: DRIVE_SCOPE,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "consent",
  });
  return `${AUTH_URL}?${query}`;
}

async function askForToken(client: Client, extra: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: client.client_id, ...(client.client_secret ? { client_secret: client.client_secret } : {}), ...extra }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
  if (body.error === "invalid_grant") throw new SignInError(`The Google sign-in has ended. ${SIGN_IN}`);
  if (!res.ok || !body.access_token) throw new Error(`Google sign-in failed (${res.status}${body.error ? `, ${body.error}` : ""}).`);
  return { ...body, access_token: body.access_token };
}

/** Swaps the code from the browser for a lasting sign-in and keeps it. Returns the first access token. */
export async function finishSignIn(client: Client, code: string, redirect: string, verifier: string): Promise<string> {
  const token = await askForToken(client, { grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier });
  if (!token.refresh_token) throw new Error("Google didn't give a lasting sign-in. Try again.");
  mkdirSync(configFolder(), { recursive: true });
  writeFileSync(tokenFile(), JSON.stringify({ refresh_token: token.refresh_token }), { mode: 0o600 });
  return token.access_token;
}

let cached: { value: string; until: number } | undefined;
export const forgetAccess = () => (cached = undefined);

export async function accessToken(): Promise<string> {
  if (cached && Date.now() < cached.until) return cached.value;
  const client = readClient();
  if (!existsSync(tokenFile())) throw new SignInError(`Parrot isn't signed in to Google on this computer. ${SIGN_IN}`);
  const { refresh_token } = JSON.parse(readFileSync(tokenFile(), "utf8")) as { refresh_token: string };
  const token = await askForToken(client, { grant_type: "refresh_token", refresh_token });
  cached = { value: token.access_token, until: Date.now() + ((token.expires_in ?? 3600) - 60) * 1000 };
  return cached.value;
}
