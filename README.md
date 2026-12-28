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
            skills["Two skills for words<br/>from-transcript, fill-in"]
            table["Table in the right panel<br/>you correct and say yes"]
            mcp["MCP server<br/>reads and saves words"]
            skills --> table
            table -->|"only after your yes"| mcp
        end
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
    actions["GitHub Actions<br/>tests, then builds"]
    pages["GitHub Pages<br/>hosts the web app"]
    cdn["jsDelivr<br/>serves the table's code"]
    table["Claude's table"]
    google["Google Cloud project<br/>sign-in, Drive API"]

    subgraph signed["Need your Google sign-in"]
        app["Web app"]
        ext["Firefox extension"]
        mcp["MCP server"]
    end

    repo -->|"push to master"| actions --> pages --> app
    repo -->|"built on the PC"| ext
    repo -->|"runs on the PC"| mcp
    repo -->|"version tag"| cdn --> table
    signed --> google

    classDef mine fill:#dcefe7,stroke:#1f7a5c,color:#12332a
    classDef outside fill:#eceff3,stroke:#8a94a3,color:#1f2733
    classDef group fill:none,stroke:#8a94a3
    class app,ext,mcp,table mine
    class repo,actions,pages,cdn,google outside
    class signed group
```

GitHub holds only code. Your words, photos, keys and transcripts never go there.

## New to Parrot?

In Claude Code in this folder, ask “show me around Parrot”. Claude walks you through the app one small step at a time, on your phone or computer, in English or Polish. It uses `.claude/skills/parrot-tour/SKILL.md`.

Without a copy of this project, give Claude (or another assistant that can open links) [the guide itself](https://raw.githubusercontent.com/Bartanakin/parrot-remake/master/.claude/skills/parrot-tour/SKILL.md) and ask it to guide you by it. The owner of the Google Cloud project has to add your Google account as a test user first.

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
   - **Authorized JavaScript origins**: `http://localhost:5173`, `http://127.0.0.1:5173`, and later the address where you host the app (e.g. `https://<you>.github.io`).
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
- **Keep it**: sign it as an unlisted add-on on addons.mozilla.org (free; `npx web-ext sign --channel unlisted`), then install the signed `.xpi`.
- If Firefox asks, allow access to `dictionary.cambridge.org` and `www.googleapis.com`.

### 4. Web app on PC and Android

Run it on this PC with `npm run dev` → <http://127.0.0.1:5173>.

To use it on the phone, it needs an HTTPS address. Host the `dist/app` folder on any static host (GitHub Pages, Netlify, Cloudflare Pages), add that address to the Google client's JavaScript origins, open it in Chrome on Android and choose **Add to Home screen / Install app**.

### 5. Claude (optional)

Sign in at <https://platform.claude.com>, create an API key, and paste it in the app's **Settings** on each device where you want **More context**. A request costs about a cent.

### 6. MCP server: Claude reads and adds words without a browser (optional)

`mcp/server.ts` runs on your computer and works on the same Google Drive file as the app. Its tools can add drafts to the scratch list, look words up, read a list or the scratch list, and fill in empty fields. None of them deletes words or replaces what is on your cards. On the scratch list, a note you jotted down gives way to the full draft made from it, and Claude can correct a draft when you ask.

1. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), in the **same project** as before: **Create client** → **Desktop app** → **Download JSON**.
2. Save that file as `google-client.json` in a folder named `.parrot` in your user folder (`C:\Users\you\.parrot`). It stays out of this repository.
3. Run `npm run mcp:signin` and sign in with the Google account you use in Parrot.
4. Start Claude Code in this folder and allow the `parrot` server from `.mcp.json`.

While the Google project is in **Testing**, Google ends the sign-in after 7 days; run step 3 again then. To undo it, delete the `.parrot` folder and the Desktop client in the Google Cloud console.

**Don't remove Parrot from your Google account's connected apps:** Google may then delete its hidden Drive folder, with all your words.

### 7. Filling in fields with Claude (optional)

In Claude Code in this folder, with the MCP server on, ask to “fill in” one of your lists. Claude suggests one Polish translation, the tone and similar words for each word that lacks them, shows you a table to correct (with the tone map, in the right panel of the Claude desktop app), and saves what you agree to. It uses `.claude/skills/parrot-fill-in/SKILL.md`.

“Fill in my scratch list” prepares the words you jotted down and shows them in the right panel, where you can correct them. They are saved only once you agree, and you see them again in the Cambridge form when you pair each word. Claude also helps you recall where you met each one, from your note, the date and what you added around then. A note of a word or two when you jot it down helps most.

### 8. Words from a transcript (optional)

Record yourself, saying “Parrot, save …” and the word when you want one. Put the transcript in `transcripts/` (git ignores that folder) or name a recording in Google Recorder, and ask Claude Code in this folder to find the words: it uses `.claude/skills/parrot-from-transcript/SKILL.md` and the MCP server. It shows you the words in a table to correct first, and adds them once you agree. They wait on the scratch list as drafts until you press **Pair with Cambridge** and save the right meaning with the Firefox extension.

### 9. Words from films on a PC (optional)

[OBS Studio](https://obsproject.com/) records the film's sound on audio track 1 and your microphone on track 2. Whisper turns both into one transcript on your own computer; the sound is not sent anywhere. It needs Python and about 1.7 GB of downloads: the program, and the speech model on the first run. To use an NVIDIA graphics card, also install `scripts\film\requirements-nvidia.txt` (1.25 GB more).

```powershell
python -m venv .whisper
.whisper\Scripts\python -m pip install -r scripts\film\requirements.txt
.whisper\Scripts\python scripts\film\transcribe.py "C:\path\to\recording.mp4"
```

In OBS: **Settings** → **Output** → **Advanced** → **Recording**, tick audio tracks 1 and 2. Then **Edit** → **Advanced Audio Properties**: Desktop Audio only on track 1, Mic/Aux only on track 2. Wear headphones, so that the microphone doesn't hear the film. The script writes the transcript to `transcripts/`, and section 8 takes over from there.

### 10. Parrot online: one address for the app and for Claude (being tested)

`server/` runs on [Cloudflare Workers](https://workers.cloudflare.com/). It hosts the web app and is an MCP server at `/mcp`, so Claude can be connected by pasting an address, with nothing installed. It has the same tools as section 6.

- Claude signs in to the server, and the server sends the person on to Google. Only apps published by claude.ai can ask to connect.
- Words pass through the server between Google Drive and Claude. They are not stored or logged there. The person's Google sign-in is stored, encrypted with a key that only their own Claude connection has.
- The app and the extension still talk to Google Drive directly.

To set it up, with a free Cloudflare account:

1. In the Google project, **Create client** → **Web application**, with the redirect URI `https://parrot.<your-subdomain>.workers.dev/google/callback`. Add `https://parrot.<your-subdomain>.workers.dev` to the JavaScript origins of the web app's own client.
2. `npx wrangler login`, then `npx wrangler secret put GOOGLE_CLIENT_ID` and `npx wrangler secret put GOOGLE_CLIENT_SECRET`. They are kept by Cloudflare, never in this repository.
3. `npm run server:deploy`.

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Web app at <http://127.0.0.1:5173>. Add `#demo` to the address to try sample words without Google. |
| `npm run server:dev` | The online server at <http://localhost:8787>. Signing in needs a `.dev.vars` file with the two secrets (git ignores it). |
| `npm test` | Tests for the list and sync logic. |
| `npm run check:cambridge` | Reads three live Cambridge entries and prints what Parrot extracts. Run it if saving stops working: Cambridge may have changed its pages. |
| `npm run build` | Type-check, then build `dist/app` and `dist/extension`. |

Code: `src/shared` (data model, Google Drive, Cambridge reader), `src/extension`, `src/app`, `mcp` (Claude's tools), `server` (Parrot online).

## Known limits

- The Cambridge word-list importer reads Cambridge's list page heuristically. It has not yet been tried on a real list (those pages need your Cambridge login). Scroll to the bottom of a long list first so every word is on the page.
- Google sign-in in the web app lasts about an hour; Parrot then renews it, sometimes with a quick Google pop-up.
