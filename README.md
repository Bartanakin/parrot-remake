# 🦜 Parrot

Learn the English words you actually meet. Jot a word down, add its meaning, and practise with short quizzes.

**[Open Parrot](https://parrot.bartanakin.workers.dev)** · [Privacy policy](https://parrot.bartanakin.workers.dev/privacy) · [Terms of service](https://parrot.bartanakin.workers.dev/terms)

It's free, in English and Polish, and there is nothing to build. Your words stay in your own Google Drive.

## Start here

1. Open <https://parrot.bartanakin.workers.dev> and press **Sign in with Google**. Tick the permission for Parrot's own folder: without it nothing can be saved.
2. On a phone, add it to the home screen: in Chrome **Add to Home screen** or **Install app**, on an iPhone Safari's **Share** button → **Add to Home Screen**.
3. Make a list, add a few words, and press **Start a quiz**.

> For now Parrot is open only to invited people: its owner has to add your Google account first, and Google ends the sign-in after 7 days.

**Want to be shown around?** Press **Connect AI agents…** on Parrot's first screen, or give Claude (or another assistant that can open links) [this guide](https://raw.githubusercontent.com/Bartanakin/parrot-remake/master/plugin/skills/parrot-tour/SKILL.md). It leads you through the app one small step at a time.

## What it does

| Part | What it does |
|---|---|
| **Web app** | Works on a computer and a phone. Quizzes with shuffled cards, one by one: **Flip cards** or **Listen & spell**. "I know it" moves a word to the learnt pile. Every card has your Polish translation, a hint, notes, photos, a tone map and similar words. |
| **Firefox extension** | Adds **+ Parrot** beside every meaning on Cambridge Dictionary. It saves the word, pronunciation, recordings, level, definition, examples, grammar and picture, together with your own notes. |
| **Claude** (optional) | Suggests translations, tone and similar words, and finds words in what you read or watch. It saves only what you agree to. |

Lists hold up to 200 words. When one is full, the next word starts a new list.

## Firefox extension

The extension works in Firefox on a computer and on Android. It is waiting for Mozilla's signature; the install link will be here. Until then you can [build it yourself](docs/own-server.md#3-firefox-extension).

- Sign in with the same Google account as in the app. If Firefox asks, allow access to `dictionary.cambridge.org` and `www.googleapis.com`.
- On your Cambridge word-list pages, **Import this list into Parrot** brings in a whole list.
- A word from a note or a transcript waits on the **scratch list**. **Pair with Cambridge** opens the dictionary, and saving the right meaning moves the word to a list.

The app works without the extension too: you can add words by hand.

## Claude

### Connect it

Once connected, Claude can work with your words directly: add drafts to the scratch list, look words up, read a list or the scratch list, and fill in empty fields. It asks before it saves, and never deletes words or replaces what is on your cards. On the scratch list, a note you jotted down gives way to the full draft made from it, and Claude can correct a draft when you ask.

1. Open [Claude's connectors](https://claude.ai/customize/connectors) → **+ Add** → **Add custom connector**.
2. Paste `https://parrot.bartanakin.workers.dev/mcp`. If it asks how to sign in, choose **OAuth**.
3. Press **Connect** and sign in with the Google account you use in Parrot.

In the terminal version of Claude Code: `claude mcp add --transport http parrot https://parrot.bartanakin.workers.dev/mcp`, then `/mcp` to sign in.

Then add the **Parrot plugin**: three skills that tell Claude how to fill in words, read transcripts and show a new user around. The connector tells every new session to use them, or to offer them if they are missing.

1. Open [Customize → Plugins](https://claude.ai/customize/plugins) on the web or in the desktop app.
2. **Add** → **Add marketplace** → **Add from a repository** → `Bartanakin/parrot-remake`. This adds only the marketplace.
3. Back on the **Plugins** page, under **From your marketplaces**, add **parrot**. It gets a green tick:

   ![The parrot plugin under "From your marketplaces", with a green tick](plugin/skills/parrot-tour/images/plugin-added.png)
4. Optional: under **Add** → **Manage marketplaces** → **⋯** beside parrot-remake, turn on **Sync automatically**, so that new versions come by themselves.

The plugin is then on your Claude account, so it also works in Claude Code when you are signed in with that account. Only if you use Claude Code without one, for example with an API key, install it on the computer: `/plugin marketplace add Bartanakin/parrot-remake`, then `/plugin install parrot@parrot-remake`. Claude Code uses a copy on the computer before the account's, so don't keep both.

**Don't remove Parrot from your Google account's connected apps:** Google may then delete its hidden Drive folder, with all your words. To disconnect Claude, use its connector settings.

### Fill in your words

Ask Claude to “fill in” one of your lists. Claude suggests one Polish translation, the tone and similar words for each word that lacks them, shows you a table to correct (with the tone map, in the right panel of the Claude desktop app), and saves what you agree to.

“Fill in my scratch list” prepares the words you jotted down and shows them in the right panel, where you can correct them. They are saved only once you agree, and you see them again in the Cambridge form when you pair each word. Claude also helps you recall where you met each one, from your note, the date and what you added around then. A note of a word or two when you jot it down helps most.

### Words from a transcript

Record yourself, saying “Parrot, save …” and the word when you want one. Give Claude the transcript, or name a recording in Google Recorder, and ask it to find the words. It shows you the words in a table to correct first, and adds them once you agree. They wait on the scratch list as drafts until you press **Pair with Cambridge** and save the right meaning with the Firefox extension.

### Words from films on a PC

[OBS Studio](https://obsproject.com/) records the film's sound on audio track 1 and your microphone on track 2. Whisper turns both into one transcript on your own computer; the sound is not sent anywhere. It needs [a copy of this project](docs/own-server.md#2-get-the-code-and-build-it), Python and about 1.7 GB of downloads: the program, and the speech model on the first run. To use an NVIDIA graphics card, also install `scripts\film\requirements-nvidia.txt` (1.25 GB more).

```powershell
python -m venv .whisper
.whisper\Scripts\python -m pip install -r scripts\film\requirements.txt
.whisper\Scripts\python scripts\film\transcribe.py "C:\path\to\recording.mp4"
```

In OBS: **Settings** → **Output** → **Advanced** → **Recording**, tick audio tracks 1 and 2. Then **Edit** → **Advanced Audio Properties**: Desktop Audio only on track 1, Mic/Aux only on track 2. Wear headphones, so that the microphone doesn't hear the film. The script writes the transcript to `transcripts/`, which git ignores. Then ask Claude to find the words in it, as above.

### More context

**✨ More context** on a card asks Claude for extra examples, collocations, prepositions, nuance and Polish equivalents for that one meaning. It needs your own paid key: sign in at <https://platform.claude.com>, create an API key, and paste it in the app's **Settings** on each device where you want it. A request costs about a cent, and the answer is saved, so it is paid for once.

## Your data

- Everything meets in one place: the hidden Parrot folder in your own Google Drive. It holds one file with your words, and your photos. Parrot can see only its own files, not the rest of your Drive.
- Each device keeps a local copy and a queue of changes. On sync it fetches the latest file, replays its queued changes on it, and saves it back.
- Your Claude API key stays in the browser where you typed it. It is never put in Google Drive.
- GitHub holds only code. Your words, photos, keys and transcripts never go there.

The parts never talk to each other directly:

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

## Known limits

- The Cambridge word-list importer reads Cambridge's list page heuristically. Scroll to the bottom of a long list first, so that every word is on the page.
- Google sign-in in the web app lasts about an hour; Parrot then renews it, sometimes with a quick Google pop-up.

## Questions and problems

Write on [the Issues page](https://github.com/Bartanakin/parrot-remake/issues). Messages there are public.

To change Parrot or run your own copy, see [Run your own Parrot](docs/own-server.md).
