import "../shared/tone.css";
import "./style.css";
import { activeWords, learntWords, scratchItems, shuffle, wordsInList } from "../shared/store.ts";
import { acceptedOps, BATCH, exportForAi, hasGaps, isSkipped, readAnswer, type Suggestion } from "../shared/aifill.ts";
import { draftCard, draftOps, type DraftRow, draftSuggestions, editRow, handMadeOps, isHandMade, isOwnCard, lookupUrl, ownCardOps, readDrafts, withSuggestions } from "../shared/drafts.ts";
import { mergeSimilar, sameWord, similarOf, similarProblem } from "../shared/similar.ts";
import { isPlaced, toneColour, toneOf, toneText } from "../shared/tone.ts";
import { createToneMap, createToneScene, isDraggingTone, type Neighbour } from "../shared/tonemap.ts";
import { LIST_LIMIT, type ScratchItem, type SimilarWord, type Tone, type Word, type WordList } from "../shared/types.ts";
import { language, msg, setLanguage, tr } from "../shared/i18n.ts";
import { pl } from "./pl.ts";
import { getApiKey, setApiKey } from "./apikey.ts";
import { CLIENT_ID, signOut } from "./auth.ts";
import { commit, getPending, getStore, getSyncState, subscribe, sync } from "./data.ts";
import { addPhotos, forgetPhotoFiles, photoUrl, removePhoto } from "./photos.ts";

/** Your choice on this device, else the browser's language. */
function applyLanguage() {
  const wanted = localStorage.getItem("parrot.language") ?? navigator.language;
  const polish = wanted.toLowerCase().startsWith("pl");
  setLanguage(polish ? "pl" : "en", polish ? pl : {});
  document.documentElement.lang = language();
}
applyLanguage();

type Mode = "flip" | "listen" | "gap";
type View =
  | { name: "home" }
  | { name: "review"; listId?: string; mode: Mode; queue: string[]; index: number; revealed: boolean; known: number; answer?: string }
  | { name: "learnt" }
  | { name: "scratch" }
  | { name: "drafts" }
  | { name: "list"; listId: string }
  | { name: "aifill"; listId: string }
  | { name: "settings"; from?: View };

const MODES: { id: Mode; icon: string; label: string; hint: string }[] = [
  { id: "flip", icon: "🃏", label: msg("Flip cards"), hint: msg("See the word, recall the meaning") },
  { id: "listen", icon: "🎧", label: msg("Listen &amp; spell"), hint: msg("Hear it, type it") },
  { id: "gap", icon: "✍️", label: msg("Fill the gap"), hint: msg("Complete the example") },
];
/** Remembered between visits, and kept when the screen redraws. */
let reviewMode: Mode = (localStorage.getItem("parrot.mode") as Mode | null) ?? "flip";

const WORD_SORTS = {
  az: "A → Z",
  za: "Z → A",
  newest: msg("Newest first"),
  oldest: msg("Oldest first"),
  level: msg("Level (A1 → C2)"),
  hardest: msg("Hardest first"),
} as const;
const LIST_SORTS = { newest: msg("Newest first"), oldest: msg("Oldest first"), name: msg("Name"), todo: msg("Most to review") } as const;
type WordSort = keyof typeof WORD_SORTS;
type ListSort = keyof typeof LIST_SORTS;
let wordSort = (localStorage.getItem("parrot.sort") as WordSort | null) ?? "az";
let listSort = (localStorage.getItem("parrot.listSort") as ListSort | null) ?? "newest";
if (!(wordSort in WORD_SORTS)) wordSort = "az";
if (!(listSort in LIST_SORTS)) listSort = "newest";

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const levelRank = (w: Word) => {
  const i = LEVELS.indexOf((w.level ?? "").toUpperCase());
  return i < 0 ? LEVELS.length : i; // no level: last
};
/** "Not yet" answers minus "I know it" answers: the words you struggle with most come first. */
const difficulty = (w: Word) => w.reviews.reduce((n, r) => n + (r.result === "notyet" ? 1 : -1), 0);

function sortWords(words: Word[]): Word[] {
  const az = (a: Word, b: Word) => a.headword.localeCompare(b.headword);
  const by: Record<WordSort, (a: Word, b: Word) => number> = {
    az,
    za: (a, b) => -az(a, b),
    newest: (a, b) => b.addedAt.localeCompare(a.addedAt) || az(a, b),
    oldest: (a, b) => a.addedAt.localeCompare(b.addedAt) || az(a, b),
    level: (a, b) => levelRank(a) - levelRank(b) || az(a, b),
    hardest: (a, b) => difficulty(b) - difficulty(a) || az(a, b),
  };
  return [...words].sort(by[wordSort]);
}

function sortMenu(kind: "word" | "list", options: Record<string, string>, current: string): string {
  return `<label class="sort">${tr("Sort")} <select data-sort="${kind}">${Object.entries(options)
    .map(([k, label]) => `<option value="${k}" ${k === current ? "selected" : ""}>${tr(label)}</option>`)
    .join("")}</select></label>`;
}

const app = document.getElementById("app")!;
let view: View = { name: "home" };
/** Words waiting for Claude, with the time the request started. */
const aiBusy = new Map<string, number>();
const aiErrors = new Map<string, string>();
/** Words unfolded in a list view, kept open across redraws. */
const openWords = new Set<string>();

const now = () => new Date().toISOString();

function toast(message: string) {
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), 2500);
}
const esc = (s: string | undefined) =>
  (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Where you are on a page: the tile you are using (or the first one in sight) and how far it is from the top of the window. */
interface Place {
  tile?: string;
  top: number;
  y: number;
}
const tiles = () => [...app.querySelectorAll<HTMLElement>("[data-tile]")];

function placeNow(): Place {
  const inSight = (el: Element) => {
    const { top, bottom } = el.getBoundingClientRect();
    return bottom > 0 && top < window.innerHeight;
  };
  const used = document.activeElement?.closest<HTMLElement>("[data-tile]");
  const all = tiles();
  const first = all.find(inSight);
  // With the start of the list in sight there is nothing to hold on to: sorting shouldn't make the page follow a word.
  const inList = first && (first !== all[0] || first.getBoundingClientRect().top <= 0);
  const el = used && inSight(used) ? used : inList ? first : undefined;
  return { tile: el?.dataset.tile, top: el?.getBoundingClientRect().top ?? 0, y: window.scrollY };
}

/** By tile, because what is above it may have changed its height. */
function returnTo(place: Place) {
  const el = place.tile === undefined ? undefined : tiles().find((t) => t.dataset.tile === place.tile);
  window.scrollTo(0, el ? window.scrollY + el.getBoundingClientRect().top - place.top : place.y);
}

const DEPTH: Record<View["name"], number> = { home: 0, list: 1, learnt: 1, scratch: 1, review: 1, aifill: 2, drafts: 2, settings: 3 };
const places = new Map<string, Place>();
const placeKey = (v: View) => `${v.name}|${"listId" in v ? v.listId : ""}`;

/** Going back returns you to the tile you left; a page you open starts at the top. */
function go(next: View) {
  const back = DEPTH[next.name] < DEPTH[view.name];
  places.set(placeKey(view), placeNow());
  view = next;
  render();
  const place = back ? places.get(placeKey(next)) : undefined;
  if (place) returnTo(place);
  else window.scrollTo(0, 0);
}

/* ---------------- shared pieces ---------------- */

/** Shown on every screen, because nothing is shared between devices until access is renewed. */
function expiredNotice(): string {
  const n = getPending();
  return `<div class="panel expired"><p><b>${tr("Google access has run out.")}</b> ${n ? tr("{n} {n|change is|changes are} only on this device, and changes from your other devices don't arrive until you reconnect.", { n }) : tr("Changes from your other devices don't arrive until you reconnect.")}</p><button data-act="sync">${tr("Reconnect")}</button></div>`;
}

function syncBadge(): string {
  const s = getSyncState();
  const pending = getPending();
  const waiting = pending ? ` · ${tr("{n} {n|change|changes} waiting", { n: pending })}` : "";
  const text = {
    idle: pending ? tr("{n} {n|change|changes} to sync", { n: pending }) : tr("Synced with Google Drive"),
    syncing: tr("Syncing…"),
    offline: `${tr("Offline")}${waiting}`,
    signedOut: tr("Not signed in"),
    expired: `${tr("Not syncing")}${waiting} · ${tr("tap to reconnect")}`,
    error: tr("Sync problem: {message}", { message: s.message ?? "" }),
  }[s.kind];
  return `<button class="badge badge-${s.kind}" data-act="sync" title="${tr("Sync now")}">${esc(text)}</button>`;
}

function header(title: string, back = true): string {
  return `<header>
    ${back ? `<button class="link" data-act="home">← ${tr("Lists")}</button>` : `<h1>🦜 Parrot</h1>`}
    ${back ? `<h2>${esc(title)}</h2>` : ""}
    <span class="spacer"></span>
    ${syncBadge()}
    ${back ? "" : `<button class="icon" data-act="settings" title="${tr("Settings")}">⚙</button>`}
  </header>${getSyncState().kind === "expired" ? expiredNotice() : ""}`;
}

function play(url?: string) {
  if (url) new Audio(url).play().catch(() => alert(tr("Could not play the recording.")));
}

/** Play buttons, with the IPA transcription unless it is hidden (front of a flip card). */
function pronButtons(w: Word, showIpa = true): string {
  const one = (label: string, p?: { ipa?: string; audio?: string }) =>
    p ? `<span class="pron"><button class="audio" data-audio="${esc(p.audio)}" ${p.audio ? "" : "disabled"} title="${tr("Play {accent} pronunciation", { accent: label })}">🔊 ${label}</button>${showIpa && p.ipa ? ` <span class="ipa">/${esc(p.ipa)}/</span>` : ""}</span>` : "";
  return one("UK", w.uk) + one("US", w.us);
}

/** Highlight the headword inside a Cambridge example. */
function mark(sentence: string, w: Word): string {
  const stem = w.headword.split(" ")[0].slice(0, Math.max(3, w.headword.length - 2));
  return esc(sentence).replace(new RegExp(`\\b(${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\w*)`, "gi"), "<mark>$1</mark>");
}

function aiLoading(id: string): string {
  const secs = Math.round((Date.now() - (aiBusy.get(id) ?? Date.now())) / 1000);
  return `<div class="ai-loading" role="status">
    <span class="spinner" aria-hidden="true"></span>
    <div><b>${tr("Asking Claude for more context…")}</b> <span class="muted" data-ai-timer="${esc(id)}">${secs} s</span><br>
    <small class="muted">${tr("Usually 10–40 seconds. You can keep going; the answer is saved when it arrives.")}</small></div>
  </div>`;
}

const photoBusy = new Set<string>();
const photoErrors = new Map<string, string>();

/** Your own context: where you met the word, and photos. */
function myContext(w: Word): string {
  const photos = w.photos ?? [];
  return `<section class="my-context" data-context-for="${esc(w.id)}">
    <h4>📍 ${tr("My context")}</h4>
    <textarea data-context="${esc(w.id)}" rows="2" placeholder="${tr("Where did you meet this word? A situation, a sentence you heard…")}">${esc(w.myContext)}</textarea>
    ${photos.length ? `<div class="photos">${photos
      .map(
        (ph) => `<figure><img data-photo-id="${esc(ph.id)}" alt="${tr("Your photo for {word}", { word: esc(w.headword) })}" />
          <button class="photo-x" data-act="rmphoto" data-id="${esc(w.id)}" data-photo="${esc(ph.id)}" title="${tr("Remove this photo")}" aria-label="${tr("Remove this photo")}">✕</button></figure>`,
      )
      .join("")}</div>` : ""}
    ${photoErrors.has(w.id) ? `<p class="error-box">⚠ ${esc(photoErrors.get(w.id))}</p>` : ""}
    ${
      photoBusy.has(w.id)
        ? `<p class="muted"><span class="spinner"></span> ${tr("Saving photo to Google Drive…")}</p>`
        : `<div class="photo-buttons">
            <label class="button secondary add-photo">📷 ${tr("Add photo")}<input type="file" accept="image/*" multiple data-photo-for="${esc(w.id)}" hidden /></label>
            ${canReadClipboard ? `<button class="secondary" data-act="pastephoto" data-id="${esc(w.id)}">📋 ${tr("Paste image")}</button>` : ""}
            <small class="muted">${tr("or press Ctrl+V here")}</small>
          </div>`
    }
  </section>`;
}

const canReadClipboard = typeof navigator.clipboard?.read === "function";

function startPhotos(wordId: string, files: File[]) {
  if (!files.length || photoBusy.has(wordId)) return;
  // Leave the note box first (this saves the note), so the screen can show the new photo.
  (document.activeElement as HTMLElement | null)?.blur();
  photoBusy.add(wordId);
  photoErrors.delete(wordId);
  render();
  void addPhotos(wordId, files)
    .catch((e) => photoErrors.set(wordId, (e as Error).message))
    .finally(() => {
      photoBusy.delete(wordId);
      render();
    });
}

/** The 📋 button: read images from the clipboard (the browser may ask for permission). */
async function pasteFromClipboard(wordId: string) {
  try {
    const files: File[] = [];
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith("image/"));
      if (type) files.push(new File([await item.getType(type)], `pasted.${type.split("/")[1]}`, { type }));
    }
    if (!files.length) throw new Error(tr("There's no image on the clipboard. Copy a picture first (e.g. right-click → Copy image)."));
    startPhotos(wordId, files);
  } catch (e) {
    const err = e as Error;
    photoErrors.set(
      wordId,
      err.name === "NotAllowedError"
        ? tr("The browser didn't allow reading the clipboard. Press Ctrl+V (or long-press → Paste on the phone) in the note box instead.")
        : err.message,
    );
    render();
  }
}

/** Which word a Ctrl+V is meant for: the context box you're in, else the card or the only open word. */
function pasteTarget(target: EventTarget | null): string | undefined {
  const el = target instanceof Element ? target : null;
  const inSection = el?.closest<HTMLElement>("[data-context-for]")?.dataset.contextFor;
  if (inSection) return inSection;
  const inWord = el?.closest<HTMLElement>("details[data-word]")?.dataset.word;
  if (inWord) return inWord;
  const sections = app.querySelectorAll<HTMLElement>("details[open] [data-context-for], .card [data-context-for]");
  return sections.length === 1 ? sections[0].dataset.contextFor : undefined;
}

/** Fills in photo <img>s after a render (they load from the cache or Google Drive). */
function showPhotos() {
  for (const img of app.querySelectorAll<HTMLImageElement>("img[data-photo-id]:not([src])")) {
    img.classList.add("loading");
    photoUrl(img.dataset.photoId!)
      .then((url) => {
        img.src = url;
        img.classList.remove("loading");
      })
      .catch(() => {
        img.classList.remove("loading");
        img.classList.add("broken");
        img.alt = tr("Photo couldn't load (offline or signed out)");
      });
  }
}

/** How formal and how positive the word is. The map itself is drawn by showTones after a render. */
function toneSection(w: Word): string {
  const t = toneOf(w);
  const sources = [...new Set([t.sources.formality, t.sources.attitude].filter(Boolean))];
  const from = w.myTone ? tr("placed by you") : sources.map((s) => (s === "Claude" ? tr("suggested by Claude") : tr("from {source}", { source: s! }))).join(", ");
  const missing = t.formality === undefined ? tr("formality not known yet") : t.attitude === undefined ? tr("attitude not known yet") : "";
  const status = isPlaced(t)
    ? `<b>${esc(toneText(t))}</b> <span class="muted">${from}${missing ? `; ${missing}` : ""}</span>`
    : `<span class="muted">${tr("Not placed yet. Click where this word belongs, or use More context and Claude will suggest a place.")}</span>`;
  return `<section class="tone" data-tone-word="${esc(w.id)}">
    <h4>🎨 ${tr("Tone")}</h4>
    <div data-tone-map></div>
    <p class="tone-status">${status}
      ${w.myTone ? `<button class="link" data-act="resettone" data-id="${esc(w.id)}">${tr("Undo my placement")}</button>` : ""}
      ${w.labels?.length ? `<br><span class="muted">Cambridge: ${w.labels.map(esc).join(", ")}</span>` : ""}</p>
    <div data-tone-scene></div>
    ${similarSection(w)}
  </section>`;
}

/** Words close in meaning but elsewhere on the map: yours, and AI suggestions, labelled as such. */
function similarSection(w: Word): string {
  const similar = similarOf(w);
  if (editing?.wordId === w.id && !editing.fill) return similarForm(w, editing);
  const add = `<p><button class="link" data-act="addsimilar" data-id="${esc(w.id)}">＋ ${tr("Add a similar word")}</button></p>`;
  if (!similar.length) return add;
  const store = getStore();
  const row = (s: SimilarWord, i: number) => {
    const saved = Object.values(store.words).some((o) => sameWord(o.headword, s.word));
    const jotted = scratchItems(store).some((o) => sameWord(o.text, s.word));
    return `<li><i style="background:${toneColour(s)}">${i + 1}</i>
      <div><b>${esc(s.word)}</b> <small class="muted">${esc(toneText(s))}${s.mine ? "" : ` · ${tr("AI suggestion")}`}</small>${s.note ? `<br>${esc(s.note)}` : ""}</div>
      ${saved ? `<small class="ok">✓ ${tr("In Parrot")}</small>` : jotted ? `<small class="muted">${tr("On scratch list")}</small>` : `<button class="link" data-act="jotsimilar" data-id="${esc(w.id)}" data-n="${i}" title="${tr("Add to the scratch list")}" aria-label="${tr("Add {word} to the scratch list", { word: esc(s.word) })}">📝</button>`}
      <button class="link" data-act="editsimilar" data-id="${esc(w.id)}" data-n="${i}" title="${tr("Edit")}" aria-label="${tr("Edit {word}", { word: esc(s.word) })}">✎</button>
      <button class="link danger" data-act="rmsimilar" data-id="${esc(w.id)}" data-n="${i}" title="${tr("Remove")}" aria-label="${tr("Remove {word}", { word: esc(s.word) })}">✕</button></li>`;
  };
  return `<h4 class="similar-head">${tr("Similar words")}</h4><ul class="similar">${similar.map(row).join("")}</ul>${add}`;
}

/** The similar word being added (no n) or corrected. Kept here so a redraw doesn't lose it. */
interface SimilarDraft {
  wordId: string;
  n?: number;
  /** Opened on tr("Check the suggestions"): it joins the suggestions there (n is its place among them), saved with the rest. */
  fill?: boolean;
  word: string;
  note: string;
  tone?: Tone;
  /** The tone was copied from that word's own card, not placed here. */
  copied?: boolean;
  error?: string;
}
let editing: SimilarDraft | undefined;
/** The saved word, or the draft from a transcript that is being checked. */
const cardOf = (id: string): Word | undefined => getStore().words[id] ?? draftCard(found.rows ?? [], id);

function similarForm(w: Word, d: SimilarDraft): string {
  return `<form class="similar-form" data-form="similar">
    <h4 class="similar-head">${d.n === undefined ? tr("Add a similar word") : tr("Edit similar word")}</h4>
    <input name="word" data-keep="1" data-similar="word" value="${esc(d.word)}" autocomplete="off" autocapitalize="off" maxlength="60" placeholder="${tr("Word or phrase close to “{word}”", { word: esc(w.headword) })}" aria-label="${tr("Similar word")}" />
    <input name="note" data-keep="1" data-similar="note" value="${esc(d.note)}" autocomplete="off" maxlength="200" placeholder="${tr("How is it different? (optional)")}" aria-label="${tr("How it differs")}" />
    <p class="muted" data-similar-tone>${d.tone ? esc(toneText(d.tone)) : tr("Click the map where it belongs.")}</p>
    <div data-similar-map></div>
    ${d.error ? `<p class="error-box">⚠ ${esc(d.error)}</p>` : ""}
    <p class="photo-buttons"><button type="submit">${!d.fill ? tr("Save") : d.n === undefined ? tr("Add") : tr("Done")}</button> <button type="button" class="secondary" data-act="cancelsimilar">${tr("Cancel")}</button></p>
  </form>`;
}

function clearSimilarError() {
  if (editing) editing.error = undefined;
  app.querySelector(".similar-form .error-box")?.remove();
}

function openSimilarForm(draft: SimilarDraft) {
  editing = draft;
  render();
  app.querySelector<HTMLInputElement>('[data-similar="word"]')?.focus();
}

/** The form's own map, with the saved word on it for comparison. */
function showSimilarMap() {
  const d = editing;
  const slot = app.querySelector("[data-similar-map]");
  const w = d && cardOf(d.wordId);
  if (!slot || !w) return;
  const suggested = d.fill ? fill.suggestions?.find((s) => s.wordId === w.id && s.tone && s.accepted)?.tone : undefined;
  const { formality, attitude } = suggested ?? toneOf(w);
  slot.append(
    createToneMap({
      headword: d.word || tr("Similar word"),
      tone: d.tone ?? {},
      neighbours: formality === undefined || attitude === undefined ? [] : [{ text: w.headword, tone: { formality, attitude }, pinned: true }],
      onChange: (tone) => {
        d.tone = tone;
        d.copied = false;
        clearSimilarError();
        app.querySelector("[data-similar-tone]")!.textContent = toneText(tone);
      },
    }),
  );
}

function saveSimilar() {
  const d = editing;
  const w = d && cardOf(d.wordId);
  if (!w) return;
  const word = d.word.replace(/\s+/g, " ").trim();
  const others = similarOf(w).filter((_, i) => d.fill || i !== d.n);
  const suggested = d.fill ? fill.suggestions!.filter((s, i) => s.wordId === w.id && s.similar && i !== d.n) : [];
  d.error = suggested.some((s) => sameWord(s.similar!.word, word)) ? tr("“{word}” is already suggested for this word.", { word }) : similarProblem(word, w.headword, others, d.tone);
  (document.activeElement as HTMLElement | null)?.blur();
  if (d.error || !d.tone) return render();
  const saved: SimilarWord = { word, note: d.note.replace(/\s+/g, " ").trim(), ...d.tone, mine: true };
  if (d.fill) {
    const suggestion: Suggestion = { wordId: w.id, field: "similar", text: "", similar: saved, accepted: true };
    if (d.n === undefined) fill.suggestions!.push(suggestion);
    else fill.suggestions![d.n] = suggestion;
    editing = undefined;
    return render();
  }
  const similar = d.n === undefined ? [...others, saved] : similarOf(w).map((s, i) => (i === d.n ? saved : s));
  editing = undefined;
  commit({ type: "setSimilar", at: now(), wordId: w.id, similar });
}

/** Before saving suggestions: takes along a similar word typed but not added yet, or shows what it still needs. */
function finishSimilar(): boolean {
  if (editing?.fill && editing.word.trim()) {
    saveSimilar();
    if (editing) {
      app.querySelector(".similar-form")?.scrollIntoView({ block: "center" });
      return false;
    }
  }
  editing = undefined;
  return true;
}

/** Draws the maps of the words that are open. In a list that can be 200 words, so not the folded ones. */
function showTones() {
  for (const section of app.querySelectorAll<HTMLElement>("[data-tone-word]")) {
    const folded = section.closest("details");
    const slot = section.querySelector("[data-tone-map]")!;
    if ((folded && !folded.open) || slot.hasChildNodes()) continue;
    const store = getStore();
    const w = store.words[section.dataset.toneWord!];
    if (!w) continue;
    const tone = toneOf(w);
    const similar = similarOf(w);
    const neighbours: Neighbour[] = similar.length ? similar.map((s, i) => ({ text: s.word, tone: s, number: i + 1 })) : wordsInList(store, w.listId).flatMap((o) => {
      const { formality, attitude } = toneOf(o);
      return o.id === w.id || o.headword === w.headword || formality === undefined || attitude === undefined ? [] : [{ text: o.headword, tone: { formality, attitude } }];
    });
    slot.append(
      createToneMap({
        headword: w.headword,
        tone,
        neighbours,
        onChange: (t) => commit({ type: "setTone", at: now(), wordId: w.id, tone: t }),
      }),
    );
    const scene = createToneScene(w.headword, tone);
    if (scene) section.querySelector("[data-tone-scene]")!.append(scene);
  }
}

/** The word's map colour and its place in words, for lists. */
function toneChip(w: Word): string {
  const t = toneOf(w);
  if (!isPlaced(t)) return "";
  return `<span class="tone-chip"><i style="background:${toneColour(t)}"></i>${esc(toneText(t))}</span>`;
}

function cardBack(w: Word): string {
  const ai = w.ai;
  const busy = aiBusy.has(w.id);
  const aiPart = ai
    ? `${busy ? aiLoading(w.id) : ""}<section class="ai${busy ? " stale" : ""}">
        <h4>${tr("More context")} <small>(Claude)</small></h4>
        ${
          ai.polish.length
            ? `<div class="po-polsku"><p><b>🇵🇱 Po polsku</b> <small class="muted">${tr("tap to add to your translation")}</small></p>
                <p>${ai.polish.map((h) => `<button class="chip" data-use-polish="${esc(h)}" data-id="${esc(w.id)}">${esc(h)}</button>`).join(" ")}</p>
                ${ai.polishNote ? `<p>${esc(ai.polishNote)}</p>` : `<p class="muted">${tr("Press “Ask again” to get notes on the Polish equivalents and Polish versions of the collocations.")}</p>`}
              </div>`
            : ""
        }
        ${ai.nuance ? `<p>${esc(ai.nuance)}</p>` : ""}
        ${ai.prepositions.length ? `<p><b>${tr("Patterns:")}</b> ${ai.prepositions.map(esc).join(" · ")}</p>` : ""}
        ${ai.collocations.length ? `<p><b>${tr("Collocations")}</b></p><ul>${ai.collocations.map((c) => `<li><b>${esc(c.phrase)}</b>${c.polish ? ` <span class="pl">(${esc(c.polish)})</span>` : ""} — ${esc(c.example)}</li>`).join("")}</ul>` : ""}
        ${ai.examples.length ? `<p><b>${tr("More examples")}</b></p><ul>${ai.examples.map((e) => `<li>${mark(e, w)}</li>`).join("")}</ul>` : ""}
        ${busy ? "" : `<button class="link" data-act="ai" data-id="${esc(w.id)}">↻ ${tr("Ask again")}</button>`}
      </section>`
    : !getApiKey()
      ? `<div class="ai"><p>✨ ${tr("<b>More context (AI)</b> needs a Claude API key on this device.")}</p>
          <button class="secondary" data-act="settings">${tr("Add your key in Settings")}</button></div>`
      : busy
        ? aiLoading(w.id)
        : `<button class="secondary" data-act="ai" data-id="${esc(w.id)}">✨ ${tr("More context (AI)")}</button>`;
  // Cambridge's suggestions sit under your field; Claude's have their own "Po polsku" section.
  const hints = w.polish;
  return `
    <div class="meaning">
      ${w.level ? `<span class="level">${esc(w.level)}</span>` : ""}
      ${w.guideword ? `<span class="gw">(${esc(w.guideword)})</span>` : ""}
      <p class="def">${esc(w.definition)}</p>
      ${w.grammar.length ? `<p class="grammar"><b>${tr("Grammar &amp; prepositions:")}</b> ${w.grammar.map((g) => `<span class="tag">${esc(g)}</span>`).join(" ")}</p>` : ""}
      ${w.examples.length ? `<ul class="examples">${w.examples.map((e) => `<li>${mark(e, w)}</li>`).join("")}</ul>` : ""}
    </div>
    ${toneSection(w)}
    <label class="polish">🇵🇱 <input data-polish="${esc(w.id)}" value="${esc(w.myPolish)}" placeholder="${tr("Your Polish translation")}" /></label>
    <label class="polish" title="${tr("Shown on the front of the flip card")}">💬 <input data-hint="${esc(w.id)}" value="${esc(w.myHint)}" placeholder="${tr("Your hint for the front of the card")}${w.guideword ? `, ${tr("e.g.")} ${esc(w.guideword.toLowerCase())}` : ""}" /></label>
    ${hints.length ? `<p class="hint">${tr("Cambridge suggests:")} ${hints.map((h) => `<button class="chip" data-use-polish="${esc(h)}" data-id="${esc(w.id)}">${esc(h)}</button>`).join(" ")}</p>` : ""}
    ${myContext(w)}
    ${aiErrors.has(w.id) ? `<p class="error-box">⚠ ${esc(aiErrors.get(w.id))}</p>` : ""}
    ${aiPart}
    ${isOwnCard(w) ? `<p class="muted">${isHandMade(w) ? tr("You added this word by hand.") : tr("Saved without Cambridge: the meaning above was written by AI.")} <a href="${esc(w.url)}" target="_blank" rel="noopener">${isHandMade(w) ? tr("Look it up on Cambridge") : tr("Look it up again")} ↗</a></p>` : `<p><a href="${esc(w.url)}" target="_blank" rel="noopener">${tr("Open in Cambridge Dictionary")} ↗</a></p>`}`;
}

/* ---------------- views ---------------- */

function home(): string {
  const store = getStore();
  const learnt = learntWords(store).length;
  const signedOut = getSyncState().kind === "signedOut";
  const lists = store.lists;
  return `${header("", false)}
  <main>
    ${!CLIENT_ID ? `<p class="error">No Google client ID configured yet. See README → Google Cloud setup.</p>` : ""}
    ${signedOut ? `<div class="panel"><p>${tr("Sign in with Google to load your words from Google Drive.")}</p><button data-act="signin">${tr("Sign in with Google")}</button></div>` : ""}
    ${jotForm()}
    <div class="panel start">
      <h3>${tr("Review")}</h3>
      <p>${tr("{n} {n|word|words} to review, {learnt} learnt.", { n: activeWords(store).length, learnt })}</p>
      <div class="modes" role="radiogroup" aria-label="${tr("Review mode")}">
        ${MODES.map(
          (m) => `<label class="mode${reviewMode === m.id ? " on" : ""}">
            <input type="radio" name="mode" value="${m.id}" ${reviewMode === m.id ? "checked" : ""}>
            <span class="mode-icon" aria-hidden="true">${m.icon}</span>
            <span><b>${tr(m.label)}</b><small>${tr(m.hint)}</small></span>
          </label>`,
        ).join("")}
      </div>
      <button data-act="review" ${activeWords(store).length ? "" : "disabled"}>${tr("Shuffle all lists")}</button>
    </div>
    <div class="lists-head"><h3>${tr("Lists")}</h3>${lists.length > 1 ? sortMenu("list", LIST_SORTS, listSort) : ""}<button class="secondary" data-act="newlist">＋ ${tr("New list")}</button></div>
    ${lists.length ? "" : `<p class="muted">${tr("No lists yet. Make one and add words by hand, or save words from Cambridge Dictionary with the Firefox extension.")}</p>`}
    <ul class="lists">
      ${sortLists(store, lists)
        .map((l) => {
          const all = wordsInList(store, l.id);
          const todo = all.filter((w) => !w.learntAt).length;
          return `<li data-tile="${esc(l.id)}">
            <button class="link listname" data-act="list" data-id="${esc(l.id)}">${esc(l.name)}</button>
            <span class="muted">${tr("{n} to review", { n: todo })} · ${all.length}/200</span>
            <button class="secondary" data-act="review" data-id="${esc(l.id)}" ${todo ? "" : "disabled"}>${tr("Review")}</button>
          </li>`;
        })
        .join("")}
    </ul>
    <p class="piles"><button class="link" data-act="scratch">📝 ${tr("Scratch list")} (${scratchItems(store).length})</button>
       <button class="link" data-act="learnt">📦 ${tr("Learnt pile")} (${learnt})</button></p>
  </main>`;
}

function review(v: Extract<View, { name: "review" }>): string {
  const w = getStore().words[v.queue[v.index]];
  if (!w) {
    return `${header(tr("Review"))}
      <main class="done"><h3>${tr("Done!")}</h3>
      <p>${tr("{n} of {total} moved to the learnt pile.", { n: v.known, total: v.queue.length })}</p>
      <button data-act="home">${tr("Back to lists")}</button></main>`;
  }
  // A word without a recording can't be a listening card: show it as a flip card instead.
  const noAudio = v.mode === "listen" && !(w.uk?.audio || w.us?.audio);
  const mode: Mode = noAudio ? "flip" : v.mode;
  let front = noAudio && !v.revealed ? `<p class="muted note">${tr("No recording for this word, so it's a flip card.")}</p>` : "";
  if (mode === "flip" || v.revealed) {
    front += `<h2 class="headword">${esc(w.headword)}</h2><p class="pos">${esc(w.pos)}</p><div class="prons">${pronButtons(w, v.revealed)}</div>`;
    // Your own hint tells you which meaning this card is about.
    if (w.myHint) front += `<p class="my-hint">💬 ${esc(w.myHint)}</p>`;
  }
  if (!v.revealed && mode === "listen") {
    const audio = w.uk?.audio ?? w.us?.audio;
    front = `<p>${tr("Listen and type the word.")}</p>
      <button class="audio big" data-audio="${esc(audio)}">🔊 ${tr("Play")}</button>
      ${w.pos ? `<p class="pos">${esc(w.pos)}</p>` : ""}
      <input class="answer" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${tr("Type what you hear")}" />`;
  }
  if (!v.revealed && mode === "gap") {
    const sentence = w.examples[0];
    const blanked = sentence
      ? esc(sentence).replace(new RegExp(w.headword.split(" ")[0].slice(0, -1) + "\\w*", "gi"), "_____")
      : `<i>${esc(w.definition || w.myPolish)}</i>`;
    front = `<p>${tr("Which word fits?")}</p><p class="gap">${blanked}</p>
      ${sentence ? `<p class="muted">${esc(w.definition)}</p>` : ""}
      <input class="answer" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${tr("Type the word")}" />`;
  }
  let check = "";
  if (v.revealed && v.answer !== undefined) {
    const ok = v.answer.trim().toLowerCase() === w.headword.toLowerCase();
    check = `<p class="${ok ? "ok" : "error"}">${ok ? `✓ ${tr("Correct spelling")}` : `✗ ${tr("You typed “{answer}”", { answer: esc(v.answer) })}`}</p>`;
  }
  return `${header(tr("Card {n} of {total}", { n: v.index + 1, total: v.queue.length }))}
  <main>
    <div class="mode-switch" role="radiogroup" aria-label="${tr("Review mode")}">
      ${MODES.map((m) => `<button class="${v.mode === m.id ? "on" : ""}" role="radio" aria-checked="${v.mode === m.id}" data-act="mode" data-mode="${m.id}">${m.icon} ${tr(m.label)}</button>`).join("")}
    </div>
    <article class="card">
      ${front}
      ${check}
      ${v.revealed ? cardBack(w) : ""}
    </article>
    <div class="actions">
      ${
        v.revealed
          ? `<button class="secondary" data-act="notyet">${tr("Not yet")} <kbd>1</kbd></button>
             <button data-act="known">${tr("I know it")} ✓ <kbd>2</kbd></button>`
          : `<button data-act="reveal">${mode === "flip" ? tr("Show meaning") : tr("Check")} <kbd>${tr("Space")}</kbd></button>`
      }
    </div>
  </main>`;
}

function sortLists(store: ReturnType<typeof getStore>, lists: WordList[]): WordList[] {
  const todo = (l: WordList) => wordsInList(store, l.id).filter((w) => !w.learntAt).length;
  const name = (a: WordList, b: WordList) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const order = new Map(store.lists.map((l, i) => [l.id, i]));
  const created = (a: WordList, b: WordList) => a.createdAt.localeCompare(b.createdAt) || order.get(a.id)! - order.get(b.id)!;
  const by: Record<ListSort, (a: WordList, b: WordList) => number> = {
    newest: (a, b) => created(b, a),
    oldest: created,
    name,
    todo: (a, b) => todo(b) - todo(a) || name(a, b),
  };
  return [...lists].sort(by[listSort]);
}

function wordRows(words: Word[], learnt: boolean): string {
  return `<ul class="words">${words
    .map(
      (w) => `<li data-tile="${esc(w.id)}"><details data-word="${esc(w.id)}" ${openWords.has(w.id) ? "open" : ""}><summary><b>${esc(w.headword)}</b> <span class="muted">${esc(w.pos)} — ${esc(w.myPolish ?? w.definition)}</span>${toneChip(w)}</summary>
        <div class="prons">${pronButtons(w)}</div>${cardBack(w)}
        ${learnt ? `<button class="secondary" data-act="unlearn" data-id="${esc(w.id)}">${tr("Back to reviewing")}</button>` : ""}
        <button class="link danger" data-act="delete" data-id="${esc(w.id)}">${tr("Delete word")}</button>
      </details></li>`,
    )
    .join("")}</ul>`;
}

function listView(listId: string): string {
  const store = getStore();
  const list = store.lists.find((l) => l.id === listId);
  if (!list) return home();
  const words = sortWords(wordsInList(store, listId));
  return `${header(list.name)}<main>
    <p><button class="link" data-act="rename" data-id="${esc(listId)}">${tr("Rename list")}</button>
       <button class="link danger" data-act="deletelist" data-id="${esc(listId)}">${tr("Delete list")}</button></p>
    ${words.length ? `<p><button class="secondary" data-act="aifill" data-id="${esc(listId)}">🤖 ${tr("Fill in with AI")}</button></p>` : ""}
    ${words.length > 1 ? sortMenu("word", WORD_SORTS, wordSort) : ""}
    ${handForm(words.length)}
    ${wordRows(words, false)}</main>`;
}

/* Adding a word by hand, for when the extension isn't there (e.g. on a phone). What is typed is kept here, so a redraw doesn't lose it. */
const noWord = () => ({ word: "", meaning: "", polish: "" });
let typed = noWord();
let handOpen = false;

function handForm(count: number): string {
  if (count >= LIST_LIMIT) return `<p class="muted">${tr("This list is full ({n} words). Make a new one for more.", { n: LIST_LIMIT })}</p>`;
  const field = (name: keyof typeof typed, label: string, max: number) =>
    `<input data-typed="${name}" data-keep="1" value="${esc(typed[name])}" maxlength="${max}" autocomplete="off" autocapitalize="off" placeholder="${label}" aria-label="${label}" />`;
  return `<details class="by-hand" data-by-hand ${handOpen || !count || Object.values(typed).some(Boolean) ? "open" : ""}><summary>＋ ${tr("Add a word by hand")}</summary>
    <form class="jot" data-form="hand">
      ${field("word", tr("Word or phrase"), 100)}${field("polish", tr("Polish translation"), 200)}${field("meaning", tr("Meaning in English"), 400)}
      <button type="submit">${tr("Add")}</button>
    </form></details>`;
}

function addByHand(listId: string) {
  if (!typed.word.trim()) return toast(tr("Type the word first."));
  const word = typed.word.trim();
  const ops = handMadeOps(typed, listId, now(), crypto.randomUUID());
  if (!ops.length) return toast(tr("Add a Polish translation or a meaning too."));
  (document.activeElement as HTMLElement | null)?.blur();
  typed = noWord();
  handOpen = true;
  commit(...ops);
  toast(tr("Added “{word}”", { word }));
  // Ready for the next one.
  app.querySelector<HTMLInputElement>('[data-typed="word"]')?.focus({ preventScroll: true });
}

/* Filling in Polish and tone with any AI: copy the words out, paste its answer back, tick what you like. */
const freshFill = () => ({ batch: 0, all: false, answer: "", error: "", unknown: 0, suggestions: undefined as Suggestion[] | undefined, openMaps: new Set<number>() });
let fill = freshFill();

function fillWords(listId: string): { words: Word[]; batches: number; total: number } {
  const words = wordsInList(getStore(), listId).filter((w) => fill.all || hasGaps(w));
  const batches = Math.max(1, Math.ceil(words.length / BATCH));
  fill.batch = Math.min(fill.batch, batches - 1);
  return { words: words.slice(fill.batch * BATCH, (fill.batch + 1) * BATCH), batches, total: words.length };
}

function suggestionRow(s: Suggestion, i: number): string {
  const label = { polish: `🇵🇱 ${tr("Polish")}`, tone: `🎨 ${tr("Tone")}`, similar: `🔀 ${tr("Similar")}` }[s.field];
  const old = typeof s.replaces === "string" ? s.replaces : s.replaces && toneText(s.replaces);
  const chip =
    s.field === "tone" &&
    `<span class="tone-chip" data-fill-chip="${i}"><i style="background:${s.tone ? toneColour(s.tone) : "transparent"}"></i><span>${s.tone ? esc(toneText(s.tone)) : tr("Not placed yet")}</span></span>
     <button class="link" data-act="fillmap" data-id="${i}" aria-expanded="${fill.openMaps.has(i)}">${fill.openMaps.has(i) ? tr("Close map") : s.tone ? tr("Change") : tr("Place it")}</button>`;
  if (s.similar) {
    if (editing?.fill && editing.n === i) return similarForm(cardOf(s.wordId)!, editing);
    const { word, note, mine } = s.similar;
    return `<div class="fill-row">
      <label><input type="checkbox" data-fill-tick="${i}" ${s.accepted ? "checked" : ""}> ${label}</label>
      <div><b>${esc(word)}</b> <span class="tone-chip"><i style="background:${toneColour(s.similar)}"></i>${esc(toneText(s.similar))}</span>${mine ? ` <small class="muted">${tr("yours")}</small>` : ""}
        <button class="link" data-act="editsuggested" data-n="${i}" aria-label="${tr("Change {word}", { word: esc(word) })}">${tr("Change")}</button>${note ? `<br><span class="muted">${esc(note)}</span>` : ""}</div>
    </div>`;
  }
  return `<div class="fill-row">
    <label><input type="checkbox" data-fill-tick="${i}" ${s.accepted ? "checked" : ""}> ${label}</label>
    <div>${chip || `<input data-fill-text="${i}" data-keep="1" value="${esc(s.text)}" aria-label="${label}" />`}
      ${old ? `<small class="muted">${tr("Replaces yours:")} ${esc(old)}</small>` : ""}</div>
    ${fill.openMaps.has(i) ? `<div class="fill-map" data-fill-map="${i}"></div>` : ""}
  </div>`;
}

/** Everything suggested for one word, with the form for adding a similar word. Shared by the AI import and the transcript words. */
function suggestionRows(w: Word): string {
  return `${fill.suggestions!.map((s, i) => (s.wordId === w.id ? suggestionRow(s, i) : "")).join("")}
    ${similarOf(w).length ? `<p class="muted">${tr("Similar words on the card now:")} ${similarOf(w).map((s) => esc(s.word)).join(", ")}</p>` : ""}
    ${
      editing?.fill && editing.wordId === w.id && editing.n === undefined
        ? similarForm(w, editing)
        : `<p><button class="link" data-act="addsuggested" data-id="${esc(w.id)}">＋ ${tr("Add a similar word")}</button></p>`
    }`;
}

function fillView(listId: string): string {
  const store = getStore();
  const list = store.lists.find((l) => l.id === listId);
  if (!list) return home();
  const back = `<p><button class="link" data-act="list" data-id="${esc(listId)}">← ${tr("Back to {name}", { name: esc(list.name) })}</button></p>`;
  if (fill.suggestions) {
    const ids = [...new Set(fill.suggestions.map((s) => s.wordId))].filter((id) => store.words[id]);
    const save = saveButton();
    return `${header(tr("Check the suggestions"))}<main>${back}
      <p>${tr("Untick what you don't want, change what isn't right, and add similar words of your own if you like. Suggestions that would replace something of yours start unticked.")}</p>
      <p class="muted">${tr("If you untick a Polish translation or a tone, Parrot remembers it and won't ask the AI for it again.")}</p>
      ${fill.unknown ? `<p class="muted">${tr("Skipped {n} {n|item that doesn't|items that don't} match a word in this list.", { n: fill.unknown })}</p>` : ""}
      ${ids.length ? "" : `<p>${tr("There is nothing new in this answer.")}</p>`}
      ${ids
        .map((id) => {
          const w = store.words[id];
          return `<section class="panel fill-word" data-tile="${esc(id)}"><p><b>${esc(w.headword)}</b> <span class="muted">${esc(w.pos)} — ${esc(w.definition)}</span></p>
            ${suggestionRows(w)}</section>`;
        })
        .join("")}
      <div class="actions"><button class="secondary" data-act="fillagain">${tr("Back")}</button>
        <button data-act="fillsave" ${save.disabled ? "disabled" : ""}>${save.text}</button></div>
    </main>`;
  }
  const { words, batches, total } = fillWords(listId);
  const skipped = fill.all ? 0 : wordsInList(store, listId).filter(isSkipped).length;
  const range = (b: number) => `${b * BATCH + 1}–${Math.min(total, (b + 1) * BATCH)}`;
  return `${header(tr("Fill in with AI"))}<main>${back}
    <div class="panel"><h3>${tr("1. Give the words to an AI")}</h3>
      <p>${tr("Copy the text into any AI chat, or download it as a file for an AI agent. It asks for one Polish translation, the tone and similar words. Your hints, context notes and photos are not included.")}</p>
      <p><label class="fill-check"><input type="checkbox" data-fill-all ${fill.all ? "checked" : ""}> ${tr("Include words that are already filled in or skipped")}</label></p>
      ${skipped ? `<p class="muted">${tr("{n} {n|word is|words are} left out because you unticked the AI's suggestion.", { n: skipped })}</p>` : ""}
      ${batches > 1 ? `<p><label class="sort">${tr("Words")} <select data-fill-batch>${Array.from({ length: batches }, (_, b) => `<option value="${b}" ${b === fill.batch ? "selected" : ""}>${range(b)}</option>`).join("")}</select> ${tr("of {total}", { total })}</label></p>` : ""}
      ${
        words.length
          ? `<p><button data-act="fillcopy">📋 ${tr("Copy {n} {n|word|words}", { n: words.length })}</button> <button class="secondary" data-act="filldownload">⬇ ${tr("Download file")}</button></p>`
          : `<p class="ok">${tr("Nothing left to ask the AI about in this list.")}</p>`
      }
    </div>
    <div class="panel"><h3>${tr("2. Bring its answer back")}</h3>
      <p>${tr("Paste the answer, or open the file an AI agent wrote.")}</p>
      <textarea data-fill-answer data-keep="1" rows="6" placeholder="[{&quot;id&quot;: …" aria-label="${tr("The AI's answer")}">${esc(fill.answer)}</textarea>
      ${fill.error ? `<p class="error-box">⚠ ${esc(fill.error)}</p>` : ""}
      <p class="photo-buttons"><button data-act="fillread">${tr("Check the suggestions")}</button>
        <label class="button secondary">📂 ${tr("Open answer file")}<input type="file" accept=".json,.md,.txt,application/json,text/*" data-fill-file hidden /></label>
        <span class="muted">${tr("Nothing is saved yet.")}</span></p>
    </div></main>`;
}

/** With nothing ticked there can still be something to remember: what you turned down. */
function saveButton(): { text: string; disabled: boolean } {
  if (view.name === "drafts") {
    const count = found.rows!.filter((r) => r.accepted).length;
    return { text: found.rows![0]?.item ? tr("Save") : tr("Save {n} ticked", { n: count }), disabled: !count };
  }
  const ticked = fill.suggestions!.filter((s) => s.accepted).length;
  const nothing = !acceptedOps(getStore(), fill.suggestions!, now()).length;
  return { text: ticked || nothing ? tr("Save {n} ticked", { n: ticked }) : tr("Skip them all"), disabled: nothing };
}

function updateTicked() {
  const save = app.querySelector<HTMLButtonElement>("[data-act=fillsave], [data-act=draftssave]")!;
  const { text, disabled } = saveButton();
  save.textContent = text;
  save.disabled = disabled;
}

/** Draws the opened maps on the review screen. Moving a dot changes the suggestion and ticks it. */
function showFillMaps() {
  for (const slot of app.querySelectorAll<HTMLElement>("[data-fill-map]")) {
    const i = Number(slot.dataset.fillMap);
    const s = fill.suggestions?.[i];
    if (s?.field !== "tone") continue;
    slot.append(
      createToneMap({
        headword: cardOf(s.wordId)?.headword ?? "",
        tone: s.tone ?? {},
        onChange: (tone) => {
          s.tone = tone;
          s.accepted = true;
          // Updated in place, so the dot keeps the focus for the arrow keys.
          const chip = app.querySelector<HTMLElement>(`[data-fill-chip="${i}"]`);
          if (chip) {
            chip.querySelector("i")!.style.background = toneColour(tone);
            chip.querySelector("span")!.textContent = toneText(tone);
          }
          const tick = app.querySelector<HTMLInputElement>(`[data-fill-tick="${i}"]`);
          if (tick) tick.checked = true;
          updateTicked();
        },
      }),
    );
  }
}

function fillAction(act: string, listId: string) {
  switch (act) {
    case "fillcopy": {
      const { words } = fillWords(listId);
      navigator.clipboard.writeText(exportForAi(words, fill.all)).then(
        () => toast(tr("Copied {n} {n|word|words}. Paste them into your AI chat.", { n: words.length })),
        () => toast(tr("The browser didn't allow copying. Use Download file instead.")),
      );
      return;
    }
    case "filldownload": {
      const name = getStore().lists.find((l) => l.id === listId)?.name ?? "words";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([exportForAi(fillWords(listId).words, fill.all)], { type: "text/markdown" }));
      a.download = `parrot-${name.replace(/[^\p{L}\p{N}]+/gu, "-")}${fill.batch ? `-${fill.batch + 1}` : ""}.md`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      return;
    }
    case "fillread":
      try {
        if (!fill.answer.trim()) throw new Error(tr("Paste the AI's answer first."));
        editing = undefined;
        Object.assign(fill, readAnswer(getStore(), listId, fill.answer), { error: "", openMaps: new Set() });
      } catch (e) {
        fill.error = (e as Error).message;
        return render();
      }
      return go(view);
    case "fillagain":
      editing = undefined;
      fill.suggestions = undefined;
      return go(view);
    case "fillsave": {
      if (!finishSimilar()) return;
      const count = (fill.suggestions ?? []).filter((s) => s.accepted).length;
      const ops = acceptedOps(getStore(), fill.suggestions ?? [], now());
      if (!ops.length) return toast(tr("Nothing to save: tick at least one suggestion that isn't empty."));
      fill = freshFill();
      commit(...ops);
      go({ name: "list", listId });
      return toast(count ? tr("Saved {n} {n|suggestion|suggestions}", { n: count }) : tr("Skipped. The AI won't be asked about these again."));
    }
  }
}

function learntView(): string {
  const words = sortWords(learntWords(getStore()));
  return `${header(tr("Learnt pile"))}<main>
    ${words.length ? "" : `<p class="muted">${tr("Words you mark “I know it” land here.")}</p>`}
    ${words.length > 1 ? sortMenu("word", WORD_SORTS, wordSort) : ""}
    ${wordRows(words, true)}</main>`;
}

/** Jot a word down now (e.g. on the phone), look it up properly later. */
function jotForm(): string {
  return `<form class="jot" data-form="jot">
    <input name="text" data-keep="1" autocomplete="off" autocapitalize="off" placeholder="📝 ${tr("Jot down a word for later")}" aria-label="${tr("Word or phrase to look up later")}" />
    <button type="submit" class="secondary">${tr("Add")}</button>
  </form>`;
}

/** What the AI prepared, shown under a draft on the scratch list. */
function draftDetails(i: ScratchItem): string {
  const d = i.draft!;
  return `${d.unsure ? `<span class="warn">⚠ ${tr("Check this one:")} ${esc(d.unsure)}</span>` : ""}
    <span>${esc(d.meaning)}</span>
    ${d.polish ? `<span>🇵🇱 ${esc(d.polish)}</span>` : ""}
    ${d.context ? `<span class="muted">📍 ${esc(d.context)}</span>` : ""}`;
}

/* Words an AI found in a transcript: open its file, tick what is right, and they wait on the scratch list. */
const freshDrafts = () => ({ answer: "", error: "", skipped: 0, rows: undefined as DraftRow[] | undefined });
let found = freshDrafts();

function draftsView(): string {
  const back = `<p><button class="link" data-act="scratch">← ${tr("Back to the scratch list")}</button></p>`;
  if (!found.rows) {
    return `${header(tr("From a transcript"))}<main>${back}
      <div class="panel"><h3>${tr("1. Give the transcript to Claude")}</h3>
        <p>${tr("While recording, say “Parrot, save” and the word. Then ask Claude Code, in the Parrot folder, to find the words in the transcript. It uses the parrot-from-transcript skill and writes a file.")}</p></div>
      <div class="panel"><h3>${tr("2. Open its file here")}</h3>
        <textarea data-draft-answer data-keep="1" rows="5" placeholder="…${tr("or paste the answer")}" aria-label="${tr("The AI's answer")}">${esc(found.answer)}</textarea>
        ${found.error ? `<p class="error-box">⚠ ${esc(found.error)}</p>` : ""}
        <p class="photo-buttons"><label class="button">📂 ${tr("Open file")}<input type="file" accept=".json,.md,.txt,application/json,text/*" data-draft-file hidden /></label>
          <button class="secondary" data-act="draftsread">${tr("Use the pasted answer")}</button> <span class="muted">${tr("Nothing is saved yet.")}</span></p>
      </div></main>`;
  }
  const save = saveButton();
  const again = !!found.rows[0]?.item;
  return `${header(again ? tr("Edit the draft") : tr("Check the words"))}<main>${back}
    <p>${again ? tr("Change what isn't right. The word stays on your scratch list until you pair it with Cambridge.") : tr("Untick what you don't want, correct what was misheard, and add similar words of your own if you like. The rest goes to your scratch list, to be paired with Cambridge.")}</p>
    ${found.skipped ? `<p class="muted">${tr("Skipped {n} {n|item that was|items that were} repeated or had no word or meaning.", { n: found.skipped })}</p>` : ""}
    ${found.rows.length ? "" : `<p>${tr("There are no words in this answer.")}</p>`}
    ${found.rows
      .map(({ text, draft: d, known, waiting, accepted }, i) => `<section class="panel fill-word draft" data-tile="draft-${i}">
        <div class="draft-head">${again ? "" : `<input type="checkbox" data-draft-tick="${i}" ${accepted ? "checked" : ""} aria-label="${tr("Save {word}", { word: esc(text) })}" />`}
          <input data-draft-text="${i}" data-keep="1" value="${esc(text)}" aria-label="${tr("Word or phrase")}" /></div>
        ${d.unsure ? `<p class="warn">⚠ ${tr("Check this one:")} ${esc(d.unsure)}</p>` : ""}
        ${known.length ? `<p class="warn">${tr("Already in Parrot: {meanings}. Tick it if this is another meaning, or to add this context to it.", { meanings: known.map((w) => esc(w.definition)).join(" · ") })}</p>` : ""}
        ${waiting ? `<p class="warn">${tr("Already waiting on your scratch list.")}</p>` : ""}
        <p>${d.pos ? `<span class="muted">${esc(d.pos)} —</span> ` : ""}${esc(d.meaning)}</p>
        <label class="fill-row"><span>📍 ${tr("Context")}</span> <textarea data-draft-context="${i}" data-keep="1" rows="3" placeholder="${tr("Where you met it")}">${esc(d.context)}</textarea></label>
        ${suggestionRows(cardOf(`draft-${i}`)!)}
      </section>`)
      .join("")}
    <div class="actions"><button class="secondary" data-act="${again ? "scratch" : "draftsagain"}">${again ? tr("Cancel") : tr("Back")}</button>
      <button data-act="draftssave" ${save.disabled ? "disabled" : ""}>${save.text}</button></div></main>`;
}

function readFound() {
  try {
    if (!found.answer.trim()) throw new Error(tr("Open the file or paste the answer first."));
    const { rows, skipped } = readDrafts(getStore(), found.answer);
    checkDrafts({ ...freshDrafts(), answer: found.answer, rows, skipped });
  } catch (e) {
    found.error = (e as Error).message;
    render();
  }
}

function checkDrafts(next: typeof found) {
  found = next;
  editing = undefined;
  fill = { ...freshFill(), suggestions: draftSuggestions(found.rows ?? []) };
  go({ name: "drafts" });
}

function scratchView(): string {
  const items = scratchItems(getStore());
  return `${header(tr("Scratch list"))}<main>
    <p class="muted">${tr("Words to look up when you have time. Open one on Cambridge and save it with the Parrot extension: it leaves this list by itself.")}</p>
    <form class="jot" data-form="jot">
      <input name="text" data-keep="1" autocomplete="off" autocapitalize="off" placeholder="${tr("Word or phrase")}" aria-label="${tr("Word or phrase")}" />
      <input name="note" data-keep="1" autocomplete="off" placeholder="${tr("Note (optional), e.g. where you saw it")}" aria-label="${tr("Note")}" />
      <button type="submit" class="secondary">${tr("Add")}</button>
    </form>
    ${items.length ? "" : `<p class="muted">${tr("Nothing here yet.")}</p>`}
    <p><button class="secondary" data-act="drafts">🎙 ${tr("From a transcript")}</button></p>
    <ul class="scratch">${items
      .map(
        (i) => `<li data-tile="${esc(i.id)}"${i.draft ? ` class="is-draft"` : ""}>
          <div><b>${esc(i.text)}</b>${i.note ? `<span class="muted"> — ${esc(i.note)}</span>` : ""}
            ${i.draft ? draftDetails(i) : ""}
            <span class="muted small">${new Date(i.addedAt).toLocaleDateString(language() === "pl" ? "pl" : undefined)}</span></div>
          <a class="button secondary" href="${esc(lookupUrl(i.text, i.draft && i.id))}" target="_blank" rel="noopener">${i.draft ? tr("Pair with Cambridge ↗") : "Cambridge ↗"}</a>
          ${i.draft ? `<button class="link" data-act="editdraft" data-id="${esc(i.id)}">${tr("Edit")}</button> <button class="link" data-act="owncard" data-id="${esc(i.id)}" title="${tr("For phrases Cambridge doesn't have")}">${tr("Save without Cambridge")}</button>` : ""}
          <button class="link danger" data-act="unscratch" data-id="${esc(i.id)}" title="${tr("Remove from the scratch list")}">✕</button>
        </li>`,
      )
      .join("")}</ul></main>`;
}

function settings(from?: View): string {
  const s = getSyncState();
  return `${header(tr("Settings"))}<main>
    ${from ? `<p><button class="link" data-act="back">← ${from.name === "review" ? tr("Back to your review") : tr("Back to your page")}</button></p>` : ""}
    <div class="panel">
      <label class="sort">🌐 Language / Język <select data-language>
        <option value="en" ${language() === "en" ? "selected" : ""}>English</option>
        <option value="pl" ${language() === "pl" ? "selected" : ""}>Polski</option>
      </select></label>
      <p class="muted">${tr("For menus and messages, on this device. Your words stay as they are.")}</p>
    </div>
    <div class="panel">
      <h3>Google Drive</h3>
      <p>${tr("Your words are kept in a hidden Parrot file in your Google Drive, so the PC, the phone and the Firefox extension all see the same lists.")}</p>
      ${s.kind === "signedOut" ? `<button data-act="signin">${tr("Sign in with Google")}</button>` : `<button class="secondary" data-act="sync">${tr("Sync now")}</button> <button class="secondary" data-act="signout">${tr("Sign out")}</button>`}
    </div>
    <div class="panel">
      <h3>${tr("Claude (AI context)")}</h3>
      <p>${tr("Used only when you press “More context”. The key is stored on this device only, never in Google Drive. Each request costs roughly a cent.")}</p>
      <input type="password" id="apikey" value="${esc(getApiKey())}" placeholder="sk-ant-…" autocomplete="off" />
      <button data-act="savekey">${tr("Save key")}</button>
      <p class="muted">${tr("Get a key: sign in at {link} (a Claude Console account, separate from claude.ai; it needs a little prepaid credit under Billing). Add the key on each device where you want AI context.", { link: `<a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com → API keys</a>` })}</p>
    </div>
  </main>`;
}

function render() {
  const focused = (document.activeElement as HTMLElement | null)?.dataset;
  const focusedPolish = focused?.polish ?? focused?.hint ?? focused?.context ?? (focused?.keep && (document.activeElement as HTMLInputElement).value ? "typing" : undefined);
  if (focusedPolish || isDraggingTone()) return; // don't wipe what is being typed or dragged
  // Arrow keys on the tone map: keep the focus on the same word's dot.
  const toneFocus = document.activeElement?.classList.contains("tone-dot")
    ? document.activeElement.closest<HTMLElement>("[data-tone-word]")?.dataset.toneWord
    : undefined;
  const place = placeNow();
  app.innerHTML =
    view.name === "home" ? home()
    : view.name === "review" ? review(view)
    : view.name === "list" ? listView(view.listId)
    : view.name === "aifill" ? fillView(view.listId)
    : view.name === "learnt" ? learntView()
    : view.name === "scratch" ? scratchView()
    : view.name === "drafts" ? draftsView()
    : settings(view.from);
  app.querySelector<HTMLInputElement>("input.answer")?.focus();
  showPhotos();
  showTones();
  showFillMaps();
  showSimilarMap();
  returnTo(place); // the page was shorter for a moment, before the maps were drawn
  if (toneFocus) app.querySelector<HTMLElement>(`[data-tone-word="${CSS.escape(toneFocus)}"] .tone-dot`)?.focus({ preventScroll: true });
}

/* ---------------- actions ---------------- */

function startReview(listId?: string) {
  const mode = reviewMode;
  const words = activeWords(getStore(), listId);
  if (!words.length) return alert(tr("No words to review here."));
  go({ name: "review", listId, mode, queue: shuffle(words).map((w) => w.id), index: 0, revealed: false, known: 0 });
}

function reveal() {
  if (view.name !== "review" || view.revealed) return;
  const answer = app.querySelector<HTMLInputElement>("input.answer")?.value;
  view = { ...view, revealed: true, answer };
  render();
}

function rate(result: "known" | "notyet") {
  if (view.name !== "review" || !view.revealed) return;
  const id = view.queue[view.index];
  commit({ type: "review", at: now(), wordId: id, result });
  view = { ...view, index: view.index + 1, revealed: false, answer: undefined, known: view.known + (result === "known" ? 1 : 0) };
  render();
}

async function askAi(id: string) {
  const w = getStore().words[id];
  if (!w || aiBusy.has(id)) return;
  aiBusy.set(id, Date.now());
  aiErrors.delete(id);
  render();
  tickTimers();
  try {
    // The AI part loads on first use. If Parrot was updated since this page opened (or the
    // local dev server stopped), the old file is gone: say so instead of a cryptic error.
    const mod = await import("./ai.ts").catch(() => {
      throw new Error(
        navigator.onLine
          ? tr("Parrot couldn't load its AI part, probably because Parrot was updated since you opened this page. Reload the page and try again.")
          : tr("You're offline. Connect to the internet and try again."),
      );
    });
    const ai = await mod.moreContext(w);
    aiBusy.delete(id);
    commit({ type: "setAi", at: now(), wordId: id, ai });
    // Your own selection stays; "Ask again" only adds to it.
    const chosen = getStore().words[id]?.similar;
    if (chosen && ai.similar?.length) commit({ type: "setSimilar", at: now(), wordId: id, similar: mergeSimilar(chosen, ai.similar) });
  } catch (e) {
    aiErrors.set(id, (e as Error).message ?? String(e));
  } finally {
    aiBusy.delete(id);
    render();
  }
}

/** Updates the "12 s" counters in place, without redrawing the card you may be typing in. */
let timer: number | undefined;
function tickTimers() {
  if (timer !== undefined) return;
  timer = window.setInterval(() => {
    if (aiBusy.size === 0) {
      clearInterval(timer);
      timer = undefined;
      return;
    }
    for (const el of app.querySelectorAll<HTMLElement>("[data-ai-timer]")) {
      const started = aiBusy.get(el.dataset.aiTimer!);
      if (started) el.textContent = `${Math.round((Date.now() - started) / 1000)} s`;
    }
  }, 1000);
}

function savePolish(id: string, text: string) {
  const w = getStore().words[id];
  if (w && (w.myPolish ?? "") !== text.trim()) commit({ type: "setPolish", at: now(), wordId: id, text });
}

app.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act],[data-audio],[data-use-polish]");
  if (!el) return;
  if (el.dataset.audio !== undefined) return play(el.dataset.audio);
  if (el.dataset.usePolish) {
    const input = app.querySelector<HTMLInputElement>(`input[data-polish="${CSS.escape(el.dataset.id!)}"]`);
    const current = input?.value.trim();
    const text = current ? `${current}, ${el.dataset.usePolish}` : el.dataset.usePolish;
    savePolish(el.dataset.id!, text);
    return render();
  }
  const id = el.dataset.id;
  switch (el.dataset.act) {
    case "aifill":
      editing = undefined;
      fill = freshFill();
      return go({ name: "aifill", listId: id! });
    case "fillmap": {
      const i = Number(id);
      if (!fill.openMaps.delete(i)) fill.openMaps.add(i);
      return render();
    }
    case "fillcopy":
    case "filldownload":
    case "fillread":
    case "fillagain":
    case "fillsave":
      if (view.name === "aifill") fillAction(el.dataset.act, view.listId);
      return;
    case "home": return go({ name: "home" });
    case "settings": return go({ name: "settings", from: view.name === "home" || view.name === "settings" ? undefined : view });
    case "back": return go(view.name === "settings" && view.from ? view.from : { name: "home" });
    case "learnt": return go({ name: "learnt" });
    case "scratch": return go({ name: "scratch" });
    case "pastephoto":
      return void pasteFromClipboard(id!);
    case "rmphoto":
      if (confirm(tr("Remove this photo?"))) removePhoto(id!, el.dataset.photo!);
      return;
    case "addsimilar":
      return openSimilarForm({ wordId: id!, word: "", note: "" });
    case "editsimilar": {
      const w = getStore().words[id!];
      const n = Number(el.dataset.n);
      const s = w && similarOf(w)[n];
      if (s) openSimilarForm({ wordId: w.id, n, word: s.word, note: s.note, tone: { formality: s.formality, attitude: s.attitude } });
      return;
    }
    case "addsuggested":
      return openSimilarForm({ wordId: id!, fill: true, word: "", note: "" });
    case "editsuggested": {
      const n = Number(el.dataset.n);
      const s = fill.suggestions?.[n];
      if (s?.similar) openSimilarForm({ wordId: s.wordId, n, fill: true, word: s.similar.word, note: s.similar.note, tone: { formality: s.similar.formality, attitude: s.similar.attitude } });
      return;
    }
    case "cancelsimilar":
      editing = undefined;
      return render();
    case "rmsimilar": {
      const w = getStore().words[id!];
      if (w) commit({ type: "setSimilar", at: now(), wordId: w.id, similar: similarOf(w).filter((_, i) => i !== Number(el.dataset.n)) });
      return;
    }
    case "jotsimilar": {
      const w = getStore().words[id!];
      const s = w && similarOf(w)[Number(el.dataset.n)];
      if (!s) return;
      const at = now();
      commit({ type: "addScratch", at, item: { id: crypto.randomUUID(), text: s.word, note: tr("similar to “{word}”", { word: w.headword }), addedAt: at } });
      return toast(tr("“{word}” is on your scratch list", { word: s.word }));
    }
    case "resettone": return commit({ type: "setTone", at: now(), wordId: id!, tone: null });
    case "drafts": return checkDrafts(freshDrafts());
    case "editdraft": {
      const item = getStore().scratch?.[id!];
      if (item?.draft) checkDrafts({ ...freshDrafts(), rows: [editRow(getStore(), item)] });
      return;
    }
    case "draftsread": return readFound();
    case "draftsagain": return checkDrafts({ ...freshDrafts(), answer: found.answer });
    case "draftssave": {
      if (!finishSimilar()) return;
      const again = found.rows?.[0]?.item;
      const ops = draftOps(getStore(), withSuggestions(found.rows ?? [], fill.suggestions ?? []), now(), () => crypto.randomUUID());
      const count = ops.filter((op) => op.type === "addScratch").length;
      if (!count) return toast(again && !getStore().scratch?.[again.id] ? tr("This word isn't on the scratch list any more.") : tr("Nothing to save: the word is empty."));
      found = freshDrafts();
      commit(...ops);
      go({ name: "scratch" });
      return toast(again ? tr("Draft saved") : tr("{n} {n|word|words} waiting to be paired with Cambridge", { n: count }));
    }
    case "owncard": {
      const item = getStore().scratch?.[id!];
      if (!item?.draft) return;
      commit(...ownCardOps(item, now()));
      const saved = getStore().words[`own-${item.id}`];
      const list = getStore().lists.find((l) => l.id === saved?.listId);
      return toast(list ? tr("Saved “{word}” to {list}", { word: item.text, list: list.name }) : tr("Saved “{word}”", { word: item.text }));
    }
    case "unscratch": return commit({ type: "removeScratch", at: now(), id: id! });
    case "list": return go({ name: "list", listId: id! });
    case "review": return startReview(id);
    case "reveal": return reveal();
    case "mode": {
      // Switch mode mid-review: same queue and position, the current card starts afresh.
      reviewMode = el.dataset.mode as Mode;
      localStorage.setItem("parrot.mode", reviewMode);
      if (view.name === "review") view = { ...view, mode: reviewMode, revealed: false, answer: undefined };
      return render();
    }
    case "known": return rate("known");
    case "notyet": return rate("notyet");
    case "ai": return void askAi(id!);
    case "unlearn": return commit({ type: "unlearn", at: now(), wordId: id! });
    case "delete": {
      const w = getStore().words[id!];
      if (w && confirm(tr("Delete “{word}” ({meaning})?", { word: w.headword, meaning: (w.definition || w.myPolish || "").slice(0, 60) }))) {
        commit({ type: "deleteWord", at: now(), wordId: id! });
        forgetPhotoFiles((w.photos ?? []).map((p) => p.id));
      }
      return;
    }
    case "deletelist": {
      const store = getStore();
      const list = store.lists.find((l) => l.id === id);
      if (!list) return;
      const words = wordsInList(store, list.id);
      const learnt = words.filter((w) => w.learntAt).length;
      const msg =
        `${tr("Delete the list “{name}”?", { name: list.name })}\n\n` +
        (words.length
          ? [tr("{n} {n|word|words} in it will be deleted too, on all your devices.", { n: words.length }), learnt && tr("This includes {n} in the learnt pile.", { n: learnt }), tr("This can't be undone.")].filter(Boolean).join(" ")
          : tr("It has no words."));
      if (!confirm(msg)) return;
      commit({ type: "deleteList", at: now(), listId: list.id });
      forgetPhotoFiles(words.flatMap((w) => (w.photos ?? []).map((p) => p.id)));
      return go({ name: "home" });
    }
    case "newlist": {
      const name = prompt(tr("Name of the new list"), tr("List {n}", { n: getStore().lists.length + 1 }))?.trim();
      if (!name) return;
      if (getStore().lists.some((l) => sameWord(l.name, name))) return alert(tr("You already have a list called “{name}”.", { name }));
      const listId = `list-${crypto.randomUUID()}`;
      commit({ type: "addList", at: now(), listId, name });
      return go({ name: "list", listId });
    }
    case "rename": {
      const list = getStore().lists.find((l) => l.id === id);
      const name = list && prompt(tr("New name for the list"), list.name)?.trim();
      if (name) commit({ type: "renameList", at: now(), listId: id!, name });
      return;
    }
    case "sync": return void sync(getSyncState().kind === "signedOut" ? "consent" : "click");
    case "signin": return void sync("consent");
    case "signout":
      signOut();
      return go({ name: "home" });
    case "savekey":
    {
      const problem = setApiKey(app.querySelector<HTMLInputElement>("#apikey")!.value);
      if (problem) return alert(problem);
    }
      // Straight back to the card you came from, where the AI button is now live.
      if (view.name === "settings" && view.from) return go(view.from);
      return alert(tr("Saved on this device."));
  }
});

app.addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  if (input.dataset.context) {
    const w = getStore().words[input.dataset.context];
    if (w && (w.myContext ?? "") !== input.value.trim()) commit({ type: "setContext", at: now(), wordId: w.id, text: input.value });
  }
  if (input.dataset.fillFile !== undefined && input.files?.[0]) {
    void input.files[0].text().then((text) => {
      if (view.name !== "aifill") return;
      fill.answer = text;
      fillAction("fillread", view.listId);
    });
    return;
  }
  if (input.dataset.draftFile !== undefined && input.files?.[0]) {
    void input.files[0].text().then((text) => {
      if (view.name !== "drafts") return;
      found.answer = text;
      readFound();
    });
    return;
  }
  if (input.dataset.photoFor && input.files?.length) return startPhotos(input.dataset.photoFor, [...input.files]);
  if (input.dataset.language !== undefined) {
    localStorage.setItem("parrot.language", input.value);
    applyLanguage();
    return render();
  }
  if (input.dataset.sort === "word") {
    wordSort = input.value as WordSort;
    localStorage.setItem("parrot.sort", wordSort);
    return render();
  }
  if (input.dataset.sort === "list") {
    listSort = input.value as ListSort;
    localStorage.setItem("parrot.listSort", listSort);
    return render();
  }
  if (input.dataset.polish) savePolish(input.dataset.polish, input.value);
  if (input.dataset.hint) {
    const w = getStore().words[input.dataset.hint];
    if (w && (w.myHint ?? "") !== input.value.trim()) commit({ type: "setHint", at: now(), wordId: w.id, text: input.value });
  }
  if (input.name === "mode") {
    reviewMode = input.value as Mode;
    localStorage.setItem("parrot.mode", reviewMode);
    render();
  }
});

// Keep what you type or tick on the tr("Fill in with AI") screen, so a redraw doesn't lose it.
app.addEventListener("input", (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset.similar) clearSimilarError();
  if (editing && el.dataset.similar === "word") {
    editing.word = el.value;
    // Already in Parrot with a place on the map? Then start from that, unless you placed it yourself.
    if (!editing.tone || editing.copied) {
      const known = Object.values(getStore().words).find((o) => o.id !== editing!.wordId && sameWord(o.headword, el.value));
      const { formality, attitude } = known ? toneOf(known) : ({} as Partial<Tone>);
      const tone = formality === undefined || attitude === undefined ? undefined : { formality, attitude };
      if (tone || editing.copied) {
        editing.tone = tone;
        editing.copied = !!tone;
        app.querySelector("[data-similar-tone]")!.textContent = tone ? `${toneText(tone)} ${tr("(as on its own card)")}` : tr("Click the map where it belongs.");
        app.querySelector("[data-similar-map]")!.replaceChildren();
        showSimilarMap();
      }
    }
  }
  if (el.dataset.typed) typed[el.dataset.typed as keyof typeof typed] = el.value;
  if (editing && el.dataset.similar === "note") editing.note = el.value;
  if (el.dataset.draftAnswer !== undefined) found.answer = el.value;
  if (el.dataset.draftText) found.rows![Number(el.dataset.draftText)].text = el.value;
  if (el.dataset.draftContext) found.rows![Number(el.dataset.draftContext)].draft.context = el.value.trim() || undefined;
  if (el.dataset.draftTick) {
    found.rows![Number(el.dataset.draftTick)].accepted = el.checked;
    updateTicked();
  }
  if (el.dataset.fillAnswer !== undefined) fill.answer = el.value;
  if (el.dataset.fillText) fill.suggestions![Number(el.dataset.fillText)].text = el.value;
  if (el.dataset.fillTick) {
    fill.suggestions![Number(el.dataset.fillTick)].accepted = el.checked;
    updateTicked();
  }
  if (el.dataset.fillAll !== undefined) {
    fill.all = el.checked;
    fill.batch = 0;
    render();
  }
  if (el.dataset.fillBatch !== undefined) {
    fill.batch = Number(el.value);
    render();
  }
});

app.addEventListener("keydown", (e) => {
  const input = e.target as HTMLInputElement;
  if ((input.dataset.polish || input.dataset.hint) && e.key === "Enter") input.blur();
  if (input.classList.contains("answer") && e.key === "Enter") reveal();
});

document.addEventListener("keydown", (e) => {
  if (view.name !== "review" || ["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement).tagName)) return;
  if (e.key === " ") {
    e.preventDefault();
    reveal();
  } else if (e.key === "1") rate("notyet");
  else if (e.key === "2") rate("known");
});

// Re-render after a Polish field loses focus, so the latest synced data shows.
app.addEventListener("focusout", (e) => {
  const d = (e.target as HTMLElement).dataset;
  if (d?.polish || d?.hint || d?.context) setTimeout(render, 0);
});

subscribe(render);
render();
void sync();

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("./sw.js");
}

// Remember which words are unfolded, so a redraw (sync, AI answer) doesn't fold them.
app.addEventListener(
  "toggle",
  (e) => {
    const d = e.target as HTMLDetailsElement;
    if (d.dataset?.byHand !== undefined) handOpen = d.open;
    const id = d.dataset?.word;
    if (!id) return;
    if (d.open) {
      openWords.add(id);
      showTones();
    } else openWords.delete(id);
  },
  true,
);

app.addEventListener("submit", (e) => {
  const form = e.target as HTMLFormElement;
  if (form.dataset.form === "similar") {
    e.preventDefault();
    return saveSimilar();
  }
  if (form.dataset.form === "hand") {
    e.preventDefault();
    if (view.name === "list") addByHand(view.listId);
    return;
  }
  if (form.dataset.form !== "jot") return;
  e.preventDefault();
  const data = new FormData(form);
  const text = String(data.get("text") ?? "").trim();
  if (!text) return;
  const note = String(data.get("note") ?? "").trim() || undefined;
  const at = now();
  (document.activeElement as HTMLElement | null)?.blur();
  form.reset();
  commit({ type: "addScratch", at, item: { id: crypto.randomUUID(), text, note, addedAt: at } });
  if (view.name === "home") toast(tr("“{word}” is on your scratch list", { word: text }));
});

// Tap a photo to see it full size; tap again (or Esc) to close.
app.addEventListener("click", (e) => {
  const img = (e.target as HTMLElement).closest<HTMLImageElement>(".photos img[src]");
  if (!img) return;
  const full = document.createElement("div");
  full.className = "photo-full";
  full.innerHTML = `<img alt="" />`;
  full.querySelector("img")!.src = img.src;
  const close = () => {
    full.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (k: KeyboardEvent) => k.key === "Escape" && close();
  full.addEventListener("click", close);
  document.addEventListener("keydown", onKey);
  document.body.append(full);
});

// Ctrl+V (or Paste on the phone) with an image on the clipboard adds it as a photo.
document.addEventListener("paste", (e) => {
  const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
  if (!images.length) return; // ordinary text paste
  const wordId = pasteTarget(e.target);
  if (!wordId) return toast(tr("Open a word (or flip a card) first, then paste the image there."));
  e.preventDefault();
  startPhotos(wordId, images);
});
