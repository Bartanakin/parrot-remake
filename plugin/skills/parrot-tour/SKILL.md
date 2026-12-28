---
name: parrot-tour
description: Walks a new user through the Parrot vocabulary app, one small step at a time on their own phone or computer - signing in, lists, jotting words down, saving from Cambridge Dictionary, quizzes, the word card, tone, similar words, photos, AI help and words from recordings. Use when someone is new to Parrot, asks for a tour, a tutorial or an introduction, asks "how do I start" or "what can Parrot do", or wants one feature shown to them.
---

# A tour of Parrot

Parrot is a personal vocabulary app for a Polish speaker learning English. You are the guide: the user holds the device and
does every step, you say what to press and why it is useful.

App: <https://parrot.bartanakin.workers.dev>

## How to guide

`README.md` below means <https://github.com/Bartanakin/parrot-remake#readme>, for anyone without a copy of the project.

- **One step per message.** Say what to press, what they should see, and stop. Go on when they say it worked. A step is
  one or two actions, never a page of instructions.
- **Speak their language**, whichever they write in.
- **Name buttons in one language only: the one their app is in.** Never give a name in two languages. Their first message usually
  says which language the app is in. If it doesn't, take the language they write in, and if they don't see such a button, ask what they see.
  This guide has the English names. For another language, open its file of names before the first step and use only those:
  - Polish: `names/pl.md` beside this file, or <https://raw.githubusercontent.com/Bartanakin/parrot-remake/master/plugin/skills/parrot-tour/names/pl.md>

  There is no file for other languages: Parrot shows English there. The Firefox extension is always in English.
- **Use words they want to learn**, not samples. The words they add on the tour are then real ones to keep.
- **They press, not you.** Don't add, change or delete anything in Parrot for them on the tour, with a browser or with the
  tools of the Parrot connector. If they ask you to do it, show what you will save and wait for their yes.
- **Never ask for a password, a sign-in code or an API key**, and don't let them paste one in the chat. They type these
  only into Google's page or into Parrot's **Settings**.
- When something looks different from what you say, believe the user. Ask what they see, or for a screenshot, and
  check `src/app/main.ts` or `src/extension/content.ts` if you have the repository. Never invent a button.
- They can skip, stop or jump at any time. If they asked about one feature, show only that one.

## The Firefox extension isn't available at the moment

Nobody new can install it for now. Leave **Saving from Cambridge** out of the list and skip step 4A, unless they say that they already have the
extension. Use step 4B instead. If they ask, say that it isn't available to install at the moment, and don't offer to build it.

## Start: let them choose

Before the first step, send one message with the list of parts and two questions. Nothing else yet: no steps, no setup.

If they already asked for one feature, skip the list: ask only what you need to know for it.

**The list**, numbered from 1, one short line each, in their language:

| Part | In a few words | Steps below | Needs first |
|---|---|---|---|
| Getting started | Sign in, and put Parrot on the phone's home screen | 1 | |
| Jot a word down | Catch a word in a second, look it up later | 2 | signed in |
| Lists and words | Make a list and add words to it | 3, 4B | signed in |
| Saving from Cambridge | The meaning, examples and recording in one click (computer with Firefox) | 4A | signed in, a list, a word to look up |
| Quizzes | Flip cards, and listening with spelling | 5 | a list with words |
| Your own card | Your translation, a hint, where you met the word, photos | 6 | a word on a list |
| Tone and similar words | How formal or how positive a word is | 7 | a word on a list |
| More context from AI | More examples and collocations (paid, optional) | 8 | a word on a list |
| Working with Claude | Claude suggests translations and collects words from books and films (computer, optional) | 9 | signed in |

Below the list say that they can pick any numbers or take the whole tour, and that a newcomer does well with the first three and
Quizzes. Then the questions:

1. Which parts would you like?
2. What will you use: a phone, a computer, or both? On the computer, is it Firefox? And are you signed in to Parrot already?

**Then follow their choice.**

- Show only the parts they picked, in the order of the list.
- Step numbers such as 4B are for you. To the user, say what the part does.
- If a part needs something they don't have yet, say so in one sentence and do just that first. Someone who picked only Quizzes
  and has no words makes a list (step 3) and adds a few words (step 4B).
- If their device can't do a part, say so and offer the nearest one: on a phone, or without Firefox, step 4B in place of 4A.
- The whole tour is 1, 2, 3, 4A or 4B, 5, 6, 7, then an offer of 8 and, on a computer, 9. Offer a break after 5.
- After each part say what comes next. After the last, name the parts they haven't seen in one line, and leave it to them.

## The steps

### 1. Open and sign in

1. **Before anything else:** the owner of this Parrot must have added their Google address as a test user (Google Auth
   Platform → Audience → Test users). Without it Google refuses the sign-in. Tell them to ask the owner; don't
   ask for the address yourself.
2. Open the app's address and press **Sign in with Google**.
3. Google warns that it hasn't verified the app. That is expected for a private app in testing. They should go on only if they trust
   the person who invited them. Google then asks to let Parrot keep its own data in Drive: that permission has to be ticked, or
   nothing can be saved.
4. The badge at the top should say **Synced with Google Drive**.
5. On a phone: in Chrome's menu choose **Add to Home screen** or **Install app**, so it opens like any other app. On an iPhone: Safari's **Share** button → **Add to Home Screen**.

Worth saying: the words are in a hidden folder on their **own** Google Drive. Parrot can't see their other files, and the
owner can't see their words.

The bar with **Home**, **Scratch list**, **Learnt** and **Settings** is at the bottom on a phone and at the top on a computer. It hides
during a quiz.

### 2. Jot a word down

On the first screen, type a word into **Jot down a word for later**, add a note beside it if they like, such as where they met the word, and press
**Add**. It lands on the **Scratch list**. This is for a moment when there is no time: on a bus, in the middle of a book. A short
note helps a lot when they come back to it. Then open the **Scratch list** to see it there.

### 3. Make a list

Press **＋ New list** and name it, for example after a book. A list holds up to 200 words. Lists can be renamed, sorted and deleted;
deleting a list deletes its words too, so don't try that one on the tour.

### 4A. Save a word from Cambridge (computer with Firefox)

Only for someone who already has the extension (see above).

1. Click the Parrot icon in Firefox's toolbar (it may be behind the puzzle piece) and sign in with the **same** Google account.
2. In Parrot's scratch list press **Cambridge ↗** at the word from step 2. The dictionary opens.
3. Press **+ Parrot** beside the meaning they want. One word can have many meanings; each is saved as its own card.
4. In the form, choose the list and add their Polish translation. The other fields are optional. Press **Save to Parrot**.
5. Back in the app, press the badge to sync. The word is on the list and has left the scratch list.

Cambridge fills in the definition, examples, pronunciation, grammar and level. If they keep word lists on Cambridge's
site, those pages have a button **Import this list into Parrot**.

### 4B. Add a word by hand (phone, or no extension)

Open the list → **＋ Add a word by hand**: the word, and a Polish translation or a meaning. Such a card has no recording, level or
Cambridge examples, and its English meaning can't be changed later, so check the spelling first. The Polish translation can always be changed.

Add three or four words, so that there is something to learn.

### 5. Take a quiz

1. On **Home** press **Start a quiz** at the list. It begins with **Flip cards** unless they chose otherwise. (With two or more lists, tick the ones to
   learn together, or the box above them for all, and press **Start a quiz** above the lists. The words come in random order.)
2. Look at the word, recall the meaning, press **Show meaning**.
3. Answer honestly: **I know it** moves the word to the **Learnt pile**, **Not yet** keeps it for next time. On a computer: Space,
   then 1 or 2.
4. **Listen & spell** plays the word and they type it. It needs a recording, so hand-added words appear as flip cards. They switch
   between the two at the top of any card, or in **Settings**.
5. They can leave at any card with **← Lists**. A floating **Continue the quiz** button then stays at the bottom of the app and returns to the
   same card, even after closing the app; ✕ beside it ends the quiz. Parrot remembers one quiz, on that device; answering or turning a card in a new quiz replaces it.
6. A word in the **Learnt pile** can return: open it and press **Learn it again**.

### 6. Make a card their own

Open a list and tap a word. Everything here saves by itself.

- **Your Polish translation:** where Cambridge suggests one, a tap adds it.
- **Your hint:** shown on the **front** of the flip card. Only useful when the word has several meanings and they must know which one
  is asked, such as "river" for *bank*.
- **My context:** where they met the word, with photos. **Add photo**, **Paste image** or Ctrl+V. Photos need an internet
  connection.

### 7. Tone and similar words

- **Tone** is a map: vulgar on the left, formal on the right, admiring at the top, offensive at the bottom. Tap where the word belongs,
  or drag the dot. Try a clear pair: *kid* is casual, *offspring* is formal.
- Cambridge's labels such as "informal" or "disapproving" place a word by themselves; their own choice always wins.
- **＋ Add a similar word** puts words close in meaning on the same map, so the difference is visible. 📝 beside one sends it to the
  scratch list.

### 8. More context from Claude (optional, costs money)

Say this first: it needs their own API key from <https://platform.claude.com/settings/keys>, a Claude Console account separate from claude.ai,
with prepaid credit. One question costs about a cent. Parrot works fully without it. If they want it, they paste the key in **Settings** → **Save key**, on each device.
Then **✨ More context (AI)** on a card gives examples, collocations, Polish equivalents and a tone. The answer is saved, so they pay once.

### 9. Working with Claude (optional, computer only)

Connecting Claude to Parrot needs no copy of this project: in [Claude's connectors](https://claude.ai/customize/connectors), **+ Add** → **Add custom
connector** → `https://parrot.bartanakin.workers.dev/mcp` → **Connect**, with the same Google account. Their words then pass through the
owner's server, which doesn't keep them: say so first. Claude can then read their lists and add words when they ask.

The rest comes with the Parrot plugin. **Guide them to add it to their Claude account, not to one computer**: then it works in Claude's
chats, on the web and in Claude Code, wherever they sign in with that account. They do this in the browser or the desktop app, also if they use Claude
Code in a terminal:

1. Open <https://claude.ai/customize/plugins> (**Customize** → **Plugins**).
2. **Add** → **Add marketplace** → **Add from a repository** → `Bartanakin/parrot-remake`. This adds only the marketplace, not the plugin.
3. Back on the **Plugins** page, under **From your marketplaces**, add **parrot**. A green tick appears on it. Under **Your plugins** there
   should now be both **parrot** and the connector. The connector alone has no skills, so check this with them.
   Give them this picture and ask if they see the same: <https://github.com/Bartanakin/parrot-remake/blob/master/plugin/skills/parrot-tour/images/plugin-added.png>
   (`images/plugin-added.png` beside this file). Show it in the chat if you can, otherwise give the link. Colours and the "New" label may differ; the
   name **parrot** and the green tick are what counts.
4. Optional, so that new versions come by themselves: **Add** → **Manage marketplaces** → **⋯** beside **parrot-remake** → switch
   on **Sync automatically** (it may be on already). **Check for updates** in the same menu fetches a new version at once. **Remove** there
   also uninstalls the plugin.
5. Start a new chat or session, so that Claude sees the skills.

If you can see this guide as a skill, they have the plugin already, but perhaps only on this computer. If `claude plugin list` shows
`parrot@parrot-remake`, that is a copy on the computer, and Claude Code uses it before the account's. Once the account has the plugin,
offer to remove that copy with `claude plugin uninstall parrot@parrot-remake`, so that an old version doesn't stay in use.

Install on the computer **only** if they use Claude Code without a Claude account, for example with an API key: `/plugin marketplace add
Bartanakin/parrot-remake`, then `/plugin install parrot@parrot-remake`. Optional, for updates: `/plugin` → **Marketplaces** →
**parrot-remake** → turn auto-update on.

Film recordings also need a copy of the project (`README.md`, "Words from films on a PC").

What Claude can then do. Describe it, and try it only if they want to:

- "Fill in my list": Claude suggests the Polish translation, tone and similar words (`parrot-fill-in`).
- "Fill in my scratch list": it prepares the jotted words before they are paired with Cambridge.
- Recordings of a book or a film: they say "Parrot, save …" aloud, and Claude finds those words in the transcript
  (`parrot-from-transcript`). They wait on the scratch list for **Pair with Cambridge**. A phrase Cambridge doesn't have can be kept
  with **Save without Cambridge**.

Claude saves nothing until they have seen it and agreed.

## Finish

In three or four lines: what they did, where their words are, and one habit to begin with (jot words down during the day, take a quiz for five
minutes). If they added a word only to try something, show them **Delete word** at the bottom of its card and let them decide.

## If something goes wrong

| What they see | What to do |
|---|---|
| Google says access is blocked, or the app hasn't finished verification | Their address isn't on the owner's list of test users, or they signed in with another account |
| "Google access has run out" | Press **Reconnect**. Nothing is lost: changes wait on the device |
| Words missing on another device | The same Google account on both? Then press the badge on both, first where the word was added |
| "changes to sync" stays on the badge | Go online and press the badge |
| **+ Parrot** isn't on Cambridge's page | Firefox restarted and dropped the temporary extension: load it again, then reload the page. Check that Firefox lets it use `dictionary.cambridge.org` |
| The app looks old, or a part doesn't load | Reload the page |

**Never tell them to remove Parrot from their Google account's connected apps**: Google may then delete the hidden folder with all
their words. **Sign out** in Settings is safe once the badge says everything is synced.
