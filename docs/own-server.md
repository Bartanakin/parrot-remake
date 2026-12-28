# Run your own Parrot

**You don't need any of this to use Parrot:** [open it here](https://parrot.bartanakin.workers.dev) instead. This page is for changing the code, for running a separate copy under your own Google and Cloudflare accounts, and for the owner, as a record of how Parrot online is set up.

## How the code reaches each part

```mermaid
flowchart LR
    repo["GitHub repository<br/>code and skills"]
    actions["GitHub Actions<br/>runs the tests"]
    cloudflare["Cloudflare Workers<br/>hosts Parrot online"]
    cdn["jsDelivr<br/>serves the table's code"]
    table["Claude's table"]
    google["Google Cloud project<br/>sign-in, Drive API"]

    subgraph signed["Need your Google sign-in"]
        app["Web app"]
        ext["Firefox extension"]
        mcp["MCP server"]
    end

    repo -->|"push to master"| actions
    repo -->|"built on the PC"| ext
    repo -->|"push to master"| cloudflare --> mcp
    cloudflare --> app
    repo -->|"version tag"| cdn --> table
    signed --> google

    classDef mine fill:#dcefe7,stroke:#1f7a5c,color:#12332a
    classDef outside fill:#eceff3,stroke:#8a94a3,color:#1f2733
    classDef group fill:none,stroke:#8a94a3
    class app,ext,mcp,table mine
    class repo,actions,cloudflare,cdn,google outside
    class signed group
```

## 1. Google Cloud (about 10 minutes)

1. Go to <https://console.cloud.google.com/>, create a project (e.g. "Parrot").
2. **APIs & Services → Library**: enable **Google Drive API**.
3. **Google Auth Platform → Branding / Audience**: user type **External**, leave it in **Testing**, and add your own Google account under **Test users**.
4. **Data access**: add the scope `https://www.googleapis.com/auth/drive.appdata`.
5. **Clients → Create client → Web application**:
   - **Authorized JavaScript origins**: `http://localhost:5173`, `http://127.0.0.1:5173`, and later the address where you host the app (step 5).
   - **Authorized redirect URIs**: the address the extension shows in its popup (it looks like `https://<long-id>.extensions.allizom.org/`). Load the extension once (step 3) to see it. For Firefox on Android, also `https://<your address>/firefox/signed-in`.
6. Copy the client ID into a file named `.env` in the project's main folder (step 2 makes it):

   ```
   VITE_GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
   ```

While the project is in **Testing**, only the test users can sign in, and Google ends their sign-in after 7 days. **Publish app** opens it to everyone. The **Branding** page then needs a home page, a privacy policy and terms of service: `src/app/public/privacy.html` and `terms.html` are written for the original Parrot and its owner, so change them for yours.

**Never delete the Google project once people use it:** everybody's hidden Parrot folder belongs to it, and Google may delete those folders with all their words.

## 2. Get the code and build it

You need [Node.js](https://nodejs.org/en/download) 24 or later.

```powershell
git clone https://github.com/Bartanakin/parrot-remake
cd parrot-remake
npm install
npm run build
```

## 3. Firefox extension

**Try it:** `about:debugging` → **This Firefox** → **Load Temporary Add-on…** → pick `dist/extension/manifest.json`. Firefox removes temporary add-ons when it restarts.

**With your own server,** first put its address in place of `parrot.bartanakin.workers.dev` in `src/extension/manifest.json` and `src/extension/background.ts`, and give the extension its own `id`.

**On Android** Firefox has no sign-in window for extensions, so Parrot signs in through a tab that returns to `/firefox/signed-in` on Parrot's address. That full address has to be among the web client's **Authorized redirect URIs**.

**Release a new version:** Mozilla signs it, and Parrot's own address hosts it. Firefox then updates it by itself, usually within a day.

1. Raise `version` in `src/extension/manifest.json` and commit.
2. `npm run ext:pack` checks it and makes two files in `dist/firefox`: the extension and its source.
3. Submit both on [addons.mozilla.org](https://addons.mozilla.org/developers/addon/submit/distribution), choosing **On your own**. Download the signed `.xpi` when Mozilla's email comes.
4. `npm run ext:release -- "path to the signed .xpi"`, commit and push. Once people have it, never change the `id` or `update_url` in the manifest: installed copies and the Google sign-in depend on them.

## 4. Web app on this computer

`npm run dev` → <http://127.0.0.1:5173>. On a phone it needs an HTTPS address: the next step gives it one.

## 5. Parrot online

`server/` runs on [Cloudflare Workers](https://workers.cloudflare.com/). It hosts the web app and is an MCP server at `/mcp`, so Claude can be connected by pasting an address, with nothing installed.

- Claude signs in to the server, and the server sends the person on to Google. Only apps published by claude.ai can ask to connect.
- Words pass through the server between Google Drive and Claude. They are not stored or logged there. The person's Google sign-in is stored, encrypted with a key that only their own Claude connection has.
- The app and the extension still talk to Google Drive directly.

To set it up, with a free Cloudflare account:

1. In the Google project, **Create client** → **Web application**, with the redirect URI `https://parrot.<your-subdomain>.workers.dev/google/callback`. Add `https://parrot.<your-subdomain>.workers.dev` to the JavaScript origins of the web app's own client.
2. `npx wrangler login`, then `npx wrangler secret put GOOGLE_CLIENT_ID` and `npx wrangler secret put GOOGLE_CLIENT_SECRET`. They are kept by Cloudflare, never in this repository.
3. `npm run server:deploy`.
4. Optional, so that every push to master goes online by itself: in Cloudflare, **Workers** → **parrot** → **Settings** → **Build**, connect the repository. Build command `npm test && npm run build:app`, deploy command `npx wrangler deploy`, and the build variable `VITE_GOOGLE_CLIENT_ID` (the web app's client ID, the same as in `.env`). If a test fails or the ID is missing, the build stops and the version online stays.

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Web app at <http://127.0.0.1:5173>. Add `#demo` to the address to try sample words without Google. |
| `npm run server:dev` | The online server at <http://localhost:8787>. Signing in needs a `.dev.vars` file with the two secrets (git ignores it). |
| `npm test` | Tests for the list and sync logic. |
| `npm run check:cambridge` | Reads three live Cambridge entries and prints what Parrot extracts. Run it if saving stops working: Cambridge may have changed its pages. |
| `npm run build` | Type-check, then build `dist/app` and `dist/extension`. |

Code: `src/shared` (data model, Google Drive, Cambridge reader), `src/extension`, `src/app`, `mcp` (Claude's tools), `server` (Parrot online), `plugin` (Claude's skills and the table for the right panel).
