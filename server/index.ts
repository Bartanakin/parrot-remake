import {
  authorizationErrorRedirect,
  AuthorizationError,
  CimdFetchError,
  GrantType,
  OAuthError,
  type OAuthHelpers,
  OAuthProvider,
} from "@cloudflare/workers-oauth-provider";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { DurableObject } from "cloudflare:workers";
import { parrotServer, turns } from "../mcp/tools.ts";
import { DRIVE_SCOPE } from "../src/shared/types.ts";
import { codeToSignIn, type GoogleClient, GoogleEnded, type GoogleSignIn, googleUrl, newVerifier, renew } from "./google.ts";
import { consentPage, problemPage } from "./pages.ts";

/**
 * Parrot online, on Cloudflare Workers: it hosts the web app's files (see wrangler.jsonc) and is the MCP server that Claude
 * connects to at /mcp.
 *
 * Who is who: Claude signs in to this server, and this server signs the person in to Google. What is kept is the person's
 * Google sign-in, encrypted so that only Claude's own pass opens it. Words are never kept or logged here.
 */
interface Env extends GoogleClient {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  CONNECTION: DurableObjectNamespace<Connection>;
}

/** Kept with Claude's lasting pass. `id` is random, so the storage says nothing about who the person is. */
interface GrantProps {
  id: string;
  refreshToken: string;
  /** The first access token, used once when Claude collects its pass. */
  first?: GoogleSignIn;
}
/** What Claude's hourly pass opens: never the lasting Google sign-in. */
interface PassProps {
  id: string;
  accessToken: string;
}

const SCOPE = "parrot";
const SCOPES = [SCOPE, "offline_access"];
/** Only Claude may ask to connect: the app's identity must be a document published on one of these. */
const CLIENTS = ["claude.ai", "claude.com"];
const DAY = 24 * 60 * 60;

/** One per connection. It runs the tools, and makes changes that arrive together wait for each other. It stores nothing. */
export class Connection extends DurableObject<Env> {
  private inTurn = turns();

  async mcp(request: Request, accessToken: string): Promise<Response> {
    const server = parrotServer({
      token: async () => accessToken,
      refused: () => {
        throw new Error("Google no longer accepts Parrot's sign-in, so nothing was read or changed. The user should disconnect Parrot in Claude's connector settings and connect it again.");
      },
      inTurn: this.inTurn,
      timeZone: "Europe/Warsaw",
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(request);
  }
}

const mcp = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const { id, accessToken } = ctx.props as PassProps;
    return env.CONNECTION.getByName(id).mcp(request, accessToken);
  },
};

const redirect = (to: string, headers = new Headers()) => {
  headers.set("Location", to);
  return new Response(null, { status: 302, headers });
};
const callback = (request: Request) => new URL("/google/callback", request.url).href;

async function askConsent(request: Request, oauth: OAuthHelpers): Promise<Response> {
  const asked = await oauth.parseAuthRequest(request);
  const details = await oauth.describeConsent(asked);
  if (!details.clientDomain || !CLIENTS.includes(details.clientDomain)) return problemPage(request, "Only Claude can connect to this Parrot server.", 403);
  const { handle, headers } = await oauth.beginConsent(asked);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.append("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
  return new Response(consentPage(request, details, handle), { headers });
}

async function readConsent(request: Request, env: Env, oauth: OAuthHelpers): Promise<Response> {
  const form = await request.formData();
  const handle = String(form.get("handle"));
  if (form.get("decision") !== "approve") return new Response(null, { status: 302, headers: (await oauth.denyConsent(request, handle)).headers });
  const approved = await oauth.approveConsent(request, handle, { scope: SCOPES });
  const verifier = newVerifier();
  const { state, headers } = await oauth.beginUpstream(approved.request, { data: { verifier }, headers: approved.headers });
  return redirect(await googleUrl(env, callback(request), state, verifier), headers);
}

async function backFromGoogle(request: Request, env: Env, oauth: OAuthHelpers): Promise<Response> {
  const { request: asked, data, headers } = await oauth.finishUpstream<{ verifier: string }>(request);
  const code = new URL(request.url).searchParams.get("code");
  if (!code) return redirect(authorizationErrorRedirect(asked, "access_denied"), headers);
  const { scope, ...first } = await codeToSignIn(env, code, callback(request), data.verifier);
  if (!scope.split(" ").includes(DRIVE_SCOPE)) return problemPage(request, "Google didn't let Parrot use its own folder in your Drive. When you connect again, tick that permission.");
  if (!first.refreshToken) return problemPage(request, "Google didn't give a lasting sign-in.");
  const id = crypto.randomUUID();
  const props: GrantProps = { id, refreshToken: first.refreshToken, first };
  const { redirectTo } = await oauth.completeAuthorization({ request: asked, userId: id, metadata: {}, scope: SCOPES, props });
  return redirect(redirectTo, headers);
}

const pages = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const oauth = env.OAUTH_PROVIDER;
    try {
      if (pathname === "/authorize" && request.method === "GET") return await askConsent(request, oauth);
      if (pathname === "/authorize" && request.method === "POST") return await readConsent(request, env, oauth);
      if (pathname === "/google/callback" && request.method === "GET") return await backFromGoogle(request, env, oauth);
    } catch (e) {
      if (e instanceof AuthorizationError) return e.redirectTo ? redirect(e.redirectTo) : problemPage(request, e.description);
      if (e instanceof CimdFetchError) return problemPage(request, "This app could not be verified.");
      if (e instanceof GoogleEnded) return problemPage(request, e.message);
      throw e;
    }
    return new Response("Not found", { status: 404 });
  },
};

/** Claude's pass ends together with Google's, and is renewed together with it. */
async function renewed(props: GrantProps, env: Env): Promise<GoogleSignIn> {
  if (props.first && props.first.until - Date.now() > 5 * 60 * 1000) return props.first;
  try {
    return await renew(env, props.refreshToken);
  } catch (e) {
    if (e instanceof GoogleEnded) throw new OAuthError("invalid_grant", { description: e.message }); // Claude then asks the person to connect again
    throw new OAuthError("temporarily_unavailable", { description: "Google can't be reached", statusCode: 503 });
  }
}

function providerAt(origin: string) {
  return new OAuthProvider<Env>({
    apiRoute: "/mcp",
    apiHandler: mcp,
    defaultHandler: pages,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    scopesSupported: SCOPES,
    requiredScopes: [SCOPE],
    resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin], resource_name: "Parrot" },
    clientIdMetadataDocumentEnabled: true, // no open registration: a stranger can't fill the storage with apps
    refreshTokenTTL: 60 * DAY,
    refreshTokenIdleTTL: 60 * DAY,
    tokenExchangeCallback: async ({ props, env }) => {
      const kept = props as GrantProps;
      const google = await renewed(kept, env);
      const pass: PassProps = { id: kept.id, accessToken: google.accessToken };
      const next: GrantProps = { id: kept.id, refreshToken: google.refreshToken ?? kept.refreshToken };
      return { accessTokenProps: pass, newProps: next, accessTokenTTL: Math.max(60, Math.floor((google.until - Date.now()) / 1000) - 60) };
    },
  });
}

let provider: { origin: string; fetch: OAuthProvider<Env>["fetch"] } | undefined;

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const { origin } = new URL(request.url); // Cloudflare delivers only requests for this Worker's own addresses
    if (provider?.origin !== origin) {
      const made = providerAt(origin);
      provider = { origin, fetch: made.fetch.bind(made) };
    }
    return provider.fetch(request, env, ctx);
  },
};
