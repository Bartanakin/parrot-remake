# Parrot: vocabulary from Cambridge Dictionary

Parrot has three parts that share one data file in your Google Drive:

| Part | Where | What it does |
|---|---|---|
| Firefox extension | `dist/extension` | Adds **+ Parrot** next to every meaning on Cambridge Dictionary. Saves the word, IPA, UK/US recordings, level, definition, examples, grammar and prepositions. The save form has the same fields as the card in the app: Polish, hint, context, photos, tone and similar words. If Cambridge shows a picture for the meaning, it is added to a new word unless you remove it. On your Cambridge word-list pages it adds **Import this list into Parrot**. |
| Web app | `dist/app` | Install it on the PC and on Android. Quizzes with shuffled cards, one by one: **Flip cards** or **Listen & spell**. "I know it" moves a word to the learnt pile. You can edit your Polish translation on every card; Cambridge's translations show only as suggestions. |
| AI context | inside the web app | **✨ More context** asks Claude for extra examples, collocations, prepositions, nuance and Polish equivalents for that one meaning. The answer is saved, so it is paid for once. |

Lists hold up to 200 words. When one is full, the next word starts a new list.

## How it all fits together

Everything meets in one place: the hidden Parrot folder in your Google Drive. The parts never talk to each other directly.

```mermaid
flowchart TB
    subgraph collect["1 · Where words come from"]
        direction LR
        notes["Your own notes<br/>typed in the app"]
        cambridge["Cambridge Dictionary<br/>meanings, IPA, recordings"]
        books["Reading aloud<br/>Google Recorder"]
        films["Films on the PC<br/>OBS, then Whisper"]
    end

    subgraph parts["2 · The parts of Parrot"]
        direction LR
        app["Web app<br/>PC and Android"]
        ext["Firefox extension<br/>+ Parrot button"]
        subgraph pc["Claude Code on the PC"]
            direction TB
            skills["Parrot plugin<br/>from-transcript, fill-in"]
            table["Table in the right panel<br/>you correct and say yes"]
            skills --> table
        end
        mcp["Parrot online<br/>MCP server for Claude"]
        table -->|"only after your yes"| mcp
    end

    drive[("3 · Google Drive<br/>hidden Parrot folder:<br/>words and photos")]

    notes --> app
    cambridge --> ext
    books -->|transcript| pc
    films -->|transcript| pc

    app <-->|sync| drive
    ext <-->|sync| drive
    mcp <-->|"read and save"| drive

    app <-->|"✨ More context"| api["Claude API<br/>your own key"]

    classDef store fill:#1f7a5c,stroke:#145240,color:#ffffff
    classDef mine fill:#dcefe7,stroke:#1f7a5c,color:#12332a
    classDef outside fill:#eceff3,stroke:#8a94a3,color:#1f2733
    classDef group fill:none,stroke:#8a94a3
    class drive store
    class collect,parts,pc group
    class ext,app,skills,table,mcp mine
    class cambridge,notes,books,films,api outside
```

A word from a note or a transcript waits on the **scratch list** in that same data file. **Pair with Cambridge** opens the dictionary, and saving the right meaning with the extension moves the word to a list.

Behind the scenes, this is how the code reaches each part, and what lets it into your Drive:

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

GitHub holds only code. Your words, photos, keys and transcripts never go there.

## New to Parrot?

With the plugin (section 6), ask Claude “show me around Parrot”. Claude walks you through the app one small step at a time, on your phone or computer, in English or Polish. It uses `plugin/skills/parrot-tour/SKILL.md`.

Without the plugin, give Claude (or another assistant that can open links) [the guide itself](https://raw.githubusercontent.com/Bartanakin/parrot-remake/master/plugin/skills/parrot-tour/SKILL.md) and ask it to guide you by it. The owner of the Google Cloud project has to add your Google account as a test user first.

## Data

- One file, `parrot-data.json`, in the hidden **app data** folder of your Google Drive. Photos are separate files in the same folder. Parrot can see only its own files, not the rest of your Drive.
- Each device keeps a local copy and a queue of changes. On sync it fetches the latest file, replays its queued changes on it, and saves it back. Two devices editing at the same time don't overwrite each other.
- Your Anthropic API key stays in the browser where you typed it. It is never put in Google Drive.

## One-time setup

### 1. Google Cloud (about 10 minutes)

1. Go to <https://console.cloud.google.com/>, create a project (e.g. "Parrot").
2. **APIs & Services → Library**: enable **Google Drive API**.
3. **Google Auth Platform → Branding / Audience**: user type **External**, leave it in **Testing**, and add your own Google account under **Test users**.
4. **Data access**: add the scope `https://www.googleapis.com/auth/drive.appdata`.
5. **Clients → Create client → Web application**:
   - **Authorized JavaScript origins**: `http://localhost:5173`, `http://127.0.0.1:5173`, and later the address where you host the app (section 10).
   - **Authorized redirect URIs**: the address the extension shows in its popup (it looks like `https://<long-id>.extensions.allizom.org/`). Load the extension once (step 3) to see it.
6. Copy the client ID into a file named `.env` in this folder:

   ```
   VITE_GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
   ```

### 2. Build

```powershell
npm install
npm run build
```

### 3. Firefox extension

- **Try it**: `about:debugging` → **This Firefox** → **Load Temporary Add-on…** → pick `dist/extension/manifest.json`. Firefox removes temporary add-ons when it restarts.
- **Give it to others**: Mozilla signs it, and Parrot's own address hosts it. Firefox then installs it with one click and updates it by itself, usually within a day.
  1. Raise `version` in `src/extension/manifest.json` and commit.
  2. `npm run ext:pack` checks it and makes two files in `dist/firefox`: the extension and its source.
  3. Submit both on [addons.mozilla.org](https://addons.mozilla.org/developers/addon/submit/distribution), choosing **On your own**. Download the signed `.xpi` when Mozilla's email comes.
  4. `npm run ext:release -- "path to the signed .xpi"`, commit and push. Never change the `id` or `update_url` in the manifest: installed copies and the Google sign-in depend on them.
- If Firefox asks, allow access to `dictionary.cambridge.org` and `www.googleapis.com`.
- **On Android** Firefox has no sign-in window for extensions, so Parrot signs in through a tab that returns to `/firefox/signed-in` on Parrot's address. Add that full address to the web client's **Authorized redirect URIs** in the Google console.

### 4. Web app on PC and Android

Run it on this PC with `npm run dev` → <http://127.0.0.1:5173>.

To use it on the phone, it needs an HTTPS address: open <https://parrot.bartanakin.workers.dev>, or your own (section 10), in Chrome on Android and choose **Add to Home screen / Install app**.

### 5. Claude (optional)

Sign in at <https://platform.claude.com>, create an API key, and paste it in the app's **Settings** on each device where you want **More context**. A request costs about a cent.

### 6. Connect Claude (optional)

Parrot online is an MCP server: it lets Claude read and add words without a browser. Its tools can add drafts to the scratch list, look words up, read a list or the scratch list, and fill in empty fields. None of them deletes words or replaces what is on your cards. On the scratch list, a note you jotted down gives way to the full draft made from it, and Claude can correct a draft when you ask.

1. Open [Claude's connectors](https://claude.ai/customize/connectors) → **+ Add** → **Add custom connector**.
2. Paste `https://parrot.bartanakin.workers.dev/mcp`, or your own server's address (section 10). If it asks how to sign in, choose **OAuth**.
3. Press **Connect** and sign in with the Google account you use in Parrot.

In the terminal version of Claude Code: `claude mcp add --transport http parrot https://parrot.bartanakin.workers.dev/mcp`, then `/mcp` to sign in.

Then add the **Parrot plugin**: three skills that tell Claude how to fill in words, read transcripts and show a new user around. The connector tells every new session to use them, or to offer them if they are missing.

1. Open [Customize → Plugins](https://claude.ai/customize/plugins) on the web or in the desktop app.
2. **Add** → **Add marketplace** → **Add from a repository** → `Bartanakin/parrot-remake`. This adds only the marketplace.
3. Back on the **Plugins** page, under **From your marketplaces**, add **parrot**. It gets a green tick:

   ![The parrot plugin under "From your marketplaces", with a green tick](plugin/skills/parrot-tour/images/plugin-added.png)
4. Optional: under **Add** → **Manage marketplaces** → **⋯** beside parrot-remake, turn on **Sync automatically**, so that new versions come by themselves.

The plugin is then on your Claude account, so it also works in Claude Code when you are signed in with that account. Only if you use Claude Code without one, for example with an API key, install it on the computer: `/plugin marketplace add Bartanakin/parrot-remake`, then `/plugin install parrot@parrot-remake`. Claude Code uses a copy on the computer before the account's, so don't keep both.

While the Google project is in **Testing**, Google ends the sign-in after 7 days; connect again then.

**Don't remove Parrot from your Google account's connected apps:** Google may then delete its hidden Drive folder, with all your words. To disconnect Claude, use its connector settings.

### 7. Filling in fields with Claude (optional)

With the connector and the plugin (section 6), ask Claude to “fill in” one of your lists. Claude suggests one Polish translation, the tone and similar words for each word that lacks them, shows you a table to correct (with the tone map, in the right panel of the Claude desktop app), and saves what you agree to. It uses `plugin/skills/parrot-fill-in/SKILL.md`.

“Fill in my scratch list” prepares the words you jotted down and shows them in the right panel, where you can correct them. They are saved only once you agree, and you see them again in the Cambridge form when you pair each word. Claude also helps you recall where you met each one, from your note, the date and what you added around then. A note of a word or two when you jot it down helps most.

### 8. Words from a transcript (optional)

Record yourself, saying “Parrot, save …” and the word when you want one. Put the transcript in `transcripts/` (git ignores that folder) or name a recording in Google Recorder, and ask Claude to find the words: it uses `plugin/skills/parrot-from-transcript/SKILL.md` and the Parrot connector. It shows you the words in a table to correct first, and adds them once you agree. They wait on the scratch list as drafts until you press **Pair with Cambridge** and save the right meaning with the Firefox extension.

### 9. Words from films on a PC (optional)

[OBS Studio](https://obsproject.com/) records the film's sound on audio track 1 and your microphone on track 2. Whisper turns both into one transcript on your own computer; the sound is not sent anywhere. It needs Python and about 1.7 GB of downloads: the program, and the speech model on the first run. To use an NVIDIA graphics card, also install `scripts\film\requirements-nvidia.txt` (1.25 GB more).

```powershell
python -m venv .whisper
.whisper\Scripts\python -m pip install -r scripts\film\requirements.txt
.whisper\Scripts\python scripts\film\transcribe.py "C:\path\to\recording.mp4"
```

In OBS: **Settings** → **Output** → **Advanced** → **Recording**, tick audio tracks 1 and 2. Then **Edit** → **Advanced Audio Properties**: Desktop Audio only on track 1, Mic/Aux only on track 2. Wear headphones, so that the microphone doesn't hear the film. The script writes the transcript to `transcripts/`, and section 8 takes over from there.

### 10. Run your own Parrot online (optional)

`server/` runs on [Cloudflare Workers](https://workers.cloudflare.com/). It hosts the web app and is an MCP server at `/mcp`, so Claude can be connected by pasting an address, with nothing installed (section 6).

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

## Known limits

- The Cambridge word-list importer reads Cambridge's list page heuristically. It has not yet been tried on a real list (those pages need your Cambridge login). Scroll to the bottom of a long list first so every word is on the page.
- Google sign-in in the web app lasts about an hour; Parrot then renews it, sometimes with a quick Google pop-up.
