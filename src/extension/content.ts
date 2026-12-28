import { CAMBRIDGE, entryBlocks, fetchPolish, type Picture, polishFor, readAllSenses, readSenses } from "../shared/cambridge.ts";
import { draftTone, joinContext, lookupUrl, ownCardOps, sameEntry } from "../shared/drafts.ts";
import { isPlaced, toneText } from "../shared/tone.ts";
import { createToneMap } from "../shared/tonemap.ts";
import { mergeSimilar } from "../shared/similar.ts";
import type { Op, ScratchItem, Tone, WordDraft } from "../shared/types.ts";
import { button, el } from "./dom.ts";
import { photoField, similarField } from "./fields.ts";
import { type Request, send, type SaveResult, type Status } from "./messages.ts";
import { patientSave } from "./patience.ts";

const isEntryPage = /\/dictionary\/english\/[^/]+/.test(location.pathname);
/** Where Cambridge sends you when it has no such entry. */
const isNoEntryPage = /^\/(spellcheck|search)\/english\//.test(location.pathname);
const isWordListPage = /\/plus\/wordlist\/\d+/.test(location.pathname);

const polishCache = new Map<string, Promise<Map<string, string[]>>>();
async function withPolish(draft: WordDraft): Promise<WordDraft> {
  const key = draft.headword.toLowerCase();
  if (!polishCache.has(key)) polishCache.set(key, fetchPolish(draft.headword).catch(() => new Map()));
  return { ...draft, polish: polishFor(await polishCache.get(key)!, draft.pos) };
}

function toast(message: string, isError = false) {
  const el = document.createElement("div");
  el.className = "parrot-toast" + (isError ? " parrot-error" : "");
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), isError ? 8000 : 3000);
}

/** Resolves at once if you are looking at this page, otherwise when you come back to it. */
const lookedAt = () =>
  new Promise<void>((resolve) => {
    const look = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", look);
      resolve();
    };
    document.addEventListener("visibilitychange", look);
    look();
  });

/** had: how many of the word's photos stay, not counting the new ones. */
async function save(ops: Op[], photos?: Extract<Request, { kind: "save" }>["photos"], had?: number): Promise<SaveResult> {
  const result = await patientSave({ kind: "save", ops, photos }, { send, had, back: lookedAt });
  if (!result.ok) toast(`Saved on this computer, not yet on Google Drive: ${result.error}${photos?.images.length ? ". The new photos weren't saved: add them again once this works." : ""}`, true);
  else if (result.photoError) toast(`The word is saved, but not all of its photos: ${result.photoError}`, true);
  return result;
}

/* ---------- Entry pages: "+ Parrot" beside every meaning opens one save form ---------- */

let status: Status | undefined;
const NEW_LIST = "__new__";
/** A phone: typing opens a keyboard over half the screen, and that keyboard has no Shift+Enter. content.css asks the same question. */
const onPhone = () => matchMedia("(pointer: coarse), (max-width: 480px)").matches;

/** One form for everything on the card: list, Polish, hint, context, photos, tone and similar words. It opens over the page, so the page's layout can't squeeze it. Enter saves (Shift+Enter: new line), Escape closes. */
function openForm(draft: WordDraft, picture: Picture | undefined, onSaved: () => void) {
  document.querySelector(".parrot-form")?.remove();
  const s = status!;
  const saved = s.saved[draft.id];
  const pair = pairing;
  const d = pair?.draft;

  // List picker: your lists (full ones greyed out), then "New list…".
  const select = el("select", { className: "parrot-field" });
  for (const l of s.lists) {
    const full = l.count >= 200 && l.id !== saved?.listId;
    select.append(el("option", { value: l.id, disabled: full, textContent: `${l.name} (${l.count}/200)${full ? " — full" : ""}` }));
  }
  select.append(el("option", { value: NEW_LIST, textContent: "+ New list…" }));
  const usable = (id?: string) => s.lists.some((l) => l.id === id && (l.count < 200 || l.id === saved?.listId));
  select.value = saved?.listId ?? (usable(s.lastListId) ? s.lastListId! : s.lists.find((l) => l.count < 200)?.id ?? NEW_LIST);
  const newName = el("input", { className: "parrot-field", placeholder: "Name of the new list", value: `List ${s.lists.length + 1}` });
  const newRow = el("label", { className: "parrot-row" }, "New list", newName);
  const syncNew = () => (newRow.hidden = select.value !== NEW_LIST);
  select.addEventListener("change", () => {
    syncNew();
    if (select.value === NEW_LIST) newName.select();
  });
  syncNew();

  const polish = el("input", { className: "parrot-field", value: saved?.myPolish ?? d?.polish ?? "", placeholder: "Your Polish translation" });
  const chips = el("div", { className: "parrot-chips" });
  void withPolish(draft).then((w) => {
    if (!w.polish.length) return;
    chips.append("Cambridge: ");
    for (const t of w.polish.slice(0, 5)) {
      const chip = el("button", { type: "button", className: "parrot-chip", textContent: t });
      chip.addEventListener("click", () => {
        polish.value = polish.value.trim() ? `${polish.value.trim()}, ${t}` : t;
        if (!onPhone()) polish.focus();
      });
      chips.append(chip);
    }
  });
  const hint = el("input", {
    className: "parrot-field",
    value: saved?.myHint ?? "",
    placeholder: `Shown on the flip card${draft.guideword ? `, e.g. ${draft.guideword.toLowerCase()}` : ""}`,
  });

  const context = el("textarea", {
    className: "parrot-field",
    rows: d?.context ? 4 : 2,
    value: joinContext(saved?.myContext, d?.context),
    placeholder: "Where you met this word, a sentence, a situation…",
  });

  // The tone map: starts from your earlier placement, Cambridge's labels or Claude's suggestion.
  const known = draftTone(d, { myTone: saved?.myTone, labels: draft.labels, aiTone: saved?.aiTone });
  // A draft's tone is saved with the card, unless you had placed the word already.
  let tone: Tone | undefined =
    d?.tone && !saved?.myTone && known.formality !== undefined && known.attitude !== undefined ? { formality: known.formality, attitude: known.attitude } : undefined;
  const shownTone = () => tone ?? known;
  const toneNote = el("small", { textContent: isPlaced(known) ? toneText(known) : "Optional: click where it belongs" });
  const toneSlot = el("div");
  // Drawn again when the similar words change, because they are on it too, numbered as in the list.
  const drawTone = () =>
    toneSlot.replaceChildren(
      createToneMap({
        headword: draft.headword,
        tone: shownTone(),
        neighbours: similar.value().map((x, i) => ({ text: x.word, tone: x, number: i + 1 })),
        onChange: (t) => {
          tone = t;
          toneNote.textContent = toneText(t);
        },
      }),
    );
  const before = saved?.similar ?? [];
  const similar = similarField(draft.headword, mergeSimilar(before, d?.similar ?? []), shownTone, drawTone);
  drawTone();
  // Cambridge's picture comes along with a new word. On a saved one it's only offered, as you may have removed it.
  const photos = photoField(saved?.photos ?? [], picture, !saved);

  const saveBtn = el("button", { type: "button", className: "parrot-primary", textContent: saved ? "Save changes" : "Save to Parrot" });
  const cancel = el("button", { type: "button", className: "parrot-secondary", textContent: "Cancel" });
  const form = el(
    "dialog",
    { className: "parrot-form" },
    el("div", { className: "parrot-title" }, el("b", { textContent: draft.headword }), ` ${draft.pos ?? ""}`),
    el("div", { className: "parrot-from", textContent: draft.definition }),
    ...(pair ? [el("div", { className: "parrot-from" }, `📝 Filled in from your draft “${pair.text}”.`)] : []),
    el("label", { className: "parrot-row" }, "List", select),
    newRow,
    el("label", { className: "parrot-row" }, "🇵🇱 Polish", polish),
    chips,
    el("label", { className: "parrot-row" }, "💬 Hint", hint),
    el("label", { className: "parrot-row" }, "📍 Context", context),
    el("div", { className: "parrot-row parrot-tone" }, "📷 Photos", photos.el),
    el("div", { className: "parrot-row parrot-tone" }, "🎨 Tone", el("div", {}, toneSlot, toneNote)),
    el("div", { className: "parrot-row parrot-tone" }, "🔀 Similar", similar.el),
    el("div", { className: "parrot-actions" }, saveBtn, cancel, el("small", { className: "parrot-keys", textContent: "Enter saves · Shift+Enter new line · Esc closes" })),
  );

  // The phone's keyboard covers the page instead of shrinking it: keep the form, and its Save button, above it.
  const seen = window.visualViewport;
  const fit = () => {
    const covered = seen ? innerHeight - seen.height * seen.scale : 0;
    const keyboard = covered > 100;
    form.style.bottom = keyboard ? `${covered}px` : "";
    form.style.maxHeight = keyboard ? `${innerHeight - covered - 12}px` : "";
    if (keyboard && form.contains(document.activeElement)) document.activeElement!.scrollIntoView({ block: "nearest" });
  };
  seen?.addEventListener("resize", fit);

  const close = () => {
    seen?.removeEventListener("resize", fit);
    form.close(); // gives the focus back to the "+ Parrot" button
    form.remove();
  };
  const submit = async () => {
    // A similar word typed but not added yet comes along, or shows what it still needs.
    if (saveBtn.disabled || !similar.finish()) return;
    saveBtn.disabled = true;
    saveBtn.textContent = photos.busy() ? "Getting the picture…" : "Saving…";
    const images = await photos.images();
    saveBtn.textContent = "Saving…";
    const at = new Date().toISOString();
    const isNew = select.value === NEW_LIST;
    const listName = isNew ? newName.value.trim() || `List ${s.lists.length + 1}` : undefined;
    const listId = isNew ? undefined : select.value;
    const ops: Op[] = [{ type: "addWord", at, word: await withPolish(draft), listId, listName }];
    if (saved && (isNew || listId !== saved.listId)) ops.push({ type: "moveWord", at, wordId: draft.id, listId, listName });
    if (polish.value.trim() !== (saved?.myPolish ?? "")) ops.push({ type: "setPolish", at, wordId: draft.id, text: polish.value });
    if (hint.value.trim() !== (saved?.myHint ?? "")) ops.push({ type: "setHint", at, wordId: draft.id, text: hint.value });
    if (context.value.trim() !== (saved?.myContext ?? "")) ops.push({ type: "setContext", at, wordId: draft.id, text: context.value });
    if (tone) ops.push({ type: "setTone", at, wordId: draft.id, tone });
    if (JSON.stringify(similar.value()) !== JSON.stringify(before)) ops.push({ type: "setSimilar", at, wordId: draft.id, similar: similar.value() });
    for (const photoId of photos.removed()) ops.push({ type: "removePhoto", at, wordId: draft.id, photoId });
    if (pair) ops.push({ type: "removeScratch", at, id: pair.id });
    const had = (saved?.photos.length ?? 0) - photos.removed().length;
    const result = await save(ops, { wordId: draft.id, images }, had).catch((e) => {
      toast(`Not finished: ${(e as Error).message}`, true);
      saveBtn.disabled = false;
      saveBtn.textContent = "Try again";
    });
    if (!result) return;
    status = result.status;
    const list = status.lists.find((l) => l.id === status!.saved[draft.id]?.listId);
    if (result.ok && !result.photoError) toast(`Saved “${draft.headword}”${list ? ` to ${list.name} (${list.count}/200)` : ""}`);
    close();
    onSaved();
    if (pair) paired(pair);
  };
  saveBtn.addEventListener("click", () => void submit());
  cancel.addEventListener("click", close);
  // Escape is handled below, so that in the small form for a similar word it closes only that one.
  form.addEventListener("cancel", (e) => e.preventDefault());
  form.addEventListener("paste", (e) => photos.paste(e));
  form.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
    const newLine = e.shiftKey || (onPhone() && e.target === context);
    if (e.key === "Enter" && !newLine && !e.isComposing && (e.target as HTMLElement).tagName !== "BUTTON") {
      e.preventDefault();
      void submit();
    }
  });
  document.body.append(form);
  form.showModal();
  (saved && !onPhone() ? polish : select).focus();
}

/* ---------- Pairing: a draft from a transcript follows you through Cambridge until you save it ---------- */

/** The draft that fills in the save form. */
let pairing: ScratchItem | undefined;
const PAIR_KEY = "parrot-draft"; // per tab, so it survives going from a near miss to the right entry

const headwords = () => entryBlocks(document).flatMap((b) => readSenses(b, location.href).map((s) => s.draft.headword));

async function startPairing() {
  const asked = location.hash.match(/^#parrot=([\w-]+)$/)?.[1];
  if (asked) {
    sessionStorage.setItem(PAIR_KEY, asked);
    history.replaceState(history.state, "", location.pathname + location.search);
    // Sent from the app just now: this copy of your words may be older than the draft.
    if (!status!.drafts.some((i) => i.id === asked)) status = await send<Status>({ kind: "refresh" });
    if (!status!.drafts.some((i) => i.id === asked)) return showMissing();
  }
  const kept = status!.drafts.find((i) => i.id === sessionStorage.getItem(PAIR_KEY));
  const names = headwords();
  const fits = (i: ScratchItem) => names.some((n) => sameEntry(n, i.text));
  // Opened from the app: that draft. Otherwise one with this page's name, or the one you were already looking for.
  pairing = asked || (kept && fits(kept)) ? kept : (status!.drafts.find(fits) ?? kept);
  showPairing();
}

function pairPanel(...children: (Node | string)[]) {
  document.querySelector(".parrot-pair")?.remove();
  document.body.append(el("div", { className: "parrot-pair" }, ...children));
}

function showMissing() {
  const load = el("button", { type: "button", className: "parrot-primary", textContent: "Load my drafts" });
  load.addEventListener("click", async () => {
    load.disabled = true;
    status = await send<Status>({ kind: "signIn" });
    pairing = status.drafts.find((i) => i.id === sessionStorage.getItem(PAIR_KEY));
    if (pairing) return showPairing();
    load.disabled = false;
    toast(status.error ? `Couldn't load your drafts: ${status.error}` : "This draft isn't on Google Drive. It may be paired already, or Parrot hasn't synced yet.", true);
  });
  pairPanel(el("b", { textContent: "Parrot doesn't have this draft here yet." }), el("div", { className: "parrot-actions" }, load));
}

function showPairing() {
  document.querySelector(".parrot-form")?.remove(); // it was filled in from another draft
  document.querySelector(".parrot-pair")?.remove();
  const item = pairing;
  const d = item?.draft;
  if (!item || !d) return;
  sessionStorage.setItem(PAIR_KEY, item.id);
  const names = headwords();
  const advice = isNoEntryPage || !names.length
    ? "Cambridge has no such entry. Pick a word from its suggestions, or try another form."
    : names.some((n) => sameEntry(n, item.text))
      ? "Press “+ Parrot” at the meaning that fits."
      : `This page is “${names[0]}”, not exactly your word. If it's what you meant, press “+ Parrot” at the meaning that fits.`;
  const tries = (d.lookup ?? []).flatMap((t, i) => [i ? " · " : "Try: ", el("a", { href: lookupUrl(t, item.id), textContent: t })]);

  const drop = el("button", { type: "button", className: "parrot-secondary", textContent: "Not this word" });
  drop.addEventListener("click", () => {
    pairing = undefined;
    sessionStorage.removeItem(PAIR_KEY);
    showPairing();
  });
  const own = el("button", { type: "button", className: "parrot-secondary", textContent: "Save without Cambridge" });
  own.addEventListener("click", async () => {
    own.disabled = true;
    const result = await save(ownCardOps(item, new Date().toISOString(), status!.lastListId));
    status = result.status;
    if (result.ok) toast(`Saved “${item.text}”`);
    paired(item);
  });
  pairPanel(
    el("div", {}, "📝 Pairing ", el("b", { textContent: item.text }), d.polish ? ` — ${d.polish}` : ""),
    el("p", { textContent: d.meaning }),
    ...(d.unsure ? [el("p", { className: "parrot-warn", textContent: `⚠ ${d.unsure}` })] : []),
    ...(d.context ? [el("p", { className: "parrot-muted", textContent: `📍 ${d.context}` })] : []),
    el("p", { className: "parrot-advice", textContent: advice }),
    ...(tries.length ? [el("p", {}, ...tries)] : []),
    el("div", { className: "parrot-actions" }, drop, own),
  );
}

/** Done with one: offer the next, so a whole transcript can be worked through in this tab. */
function paired(item: ScratchItem) {
  pairing = undefined;
  sessionStorage.removeItem(PAIR_KEY);
  const next = status!.drafts.find((i) => i.id !== item.id);
  if (!next) return pairPanel(el("b", { textContent: "✓ All your drafts are paired." }));
  pairPanel(el("b", { textContent: `✓ “${item.text}” is done.` }), el("p", {}, `${status!.drafts.length} left. Next: `, el("a", { href: lookupUrl(next.text, next.id), textContent: `${next.text} →` })));
}

async function addSaveButtons() {
  status = await send<Status>({ kind: "status" });
  for (const block of entryBlocks(document)) {
    for (const { el: senseEl, draft, picture } of readSenses(block, location.href)) {
      if (senseEl.querySelector(".parrot-save")) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "parrot-save";
      const mark = () => {
        const saved = status?.saved[draft.id];
        const list = status?.lists.find((l) => l.id === saved?.listId);
        button.textContent = saved ? `✓ ${list?.name ?? "In Parrot"}` : "+ Parrot";
        button.classList.toggle("parrot-saved", !!saved);
        button.title = saved ? "In Parrot — click to edit, or move it to another list" : `Save “${draft.headword}” (this meaning) to Parrot`;
      };
      mark();
      button.addEventListener("click", () => {
        if (!status) return;
        openForm(draft, picture, () => document.querySelectorAll<HTMLButtonElement>(".parrot-save").forEach((b) => b.dispatchEvent(new Event("parrot:refresh"))));
      });
      button.addEventListener("parrot:refresh", mark);
      const anchor = senseEl.querySelector(".ddef_h") ?? senseEl;
      anchor.prepend(button);
    }
  }
}

/* ---------- Word list pages: import the whole Cambridge list ---------- */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface ListItem {
  url: string;
  senseId?: string;
  definition: string;
}

/** Cambridge does not document its word-list markup, so this reads it defensively. */
function readListItems(): ListItem[] {
  const main = document.querySelector("main, #main, .page") ?? document.body;
  const links = [...main.querySelectorAll<HTMLAnchorElement>('a[href*="/dictionary/english/"]')];
  const items = new Map<string, ListItem>();
  for (const a of links) {
    const row = a.closest("li, tr, .wordlist-item, [data-wl-senseid], [data-senseid], [data-sense-id]") ?? a.parentElement!;
    const senseId =
      row.getAttribute("data-wl-senseid") ??
      row.getAttribute("data-senseid") ??
      row.getAttribute("data-sense-id") ??
      row.querySelector("[data-wl-senseid],[data-senseid],[data-sense-id]")?.getAttribute("data-wl-senseid") ??
      undefined;
    const url = new URL(a.getAttribute("href")!, CAMBRIDGE);
    // Only real entries (".../dictionary/english/<word>"), not the dictionary's home page or menus.
    if (!/\/dictionary\/english\/[^/]+/.test(url.pathname)) continue;
    if (a.closest("header, nav, footer, .hdn, [aria-hidden='true']")) continue;
    const definition = (row.textContent ?? "").replace(/\s+/g, " ").trim();
    const key = senseId ?? url.pathname + "|" + definition;
    if (!items.has(key)) items.set(key, { url: url.href, senseId: senseId ?? (url.hash.slice(1) || undefined), definition });
  }
  return [...items.values()];
}

/**
 * Cambridge shows 50 words and loads the next 50 only as you scroll, from
 * /plus/wordlist/<id>/entries/<page>/<filter> (JSON, 50 per page). Reading those pages
 * gets the whole list without scrolling. Falls back to the words on screen if that fails.
 */
async function fetchAllListItems(onPage: (count: number) => void): Promise<ListItem[] | undefined> {
  const id = location.pathname.match(/\/plus\/wordlist\/(\d+)/)?.[1];
  if (!id) return undefined;
  const filter = document.querySelector<HTMLSelectElement>(".js-plus-select-go")?.value ?? "";
  const text = (html: string) => (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "").replace(/\s+/g, " ").trim();
  const items = new Map<string, ListItem>();
  for (let page = 1; page <= 60; page++) {
    let entries: { entryUrl?: string; headword?: string; definition?: string }[];
    try {
      const res = await fetch(`${CAMBRIDGE}/plus/wordlist/${id}/entries/${page}/${encodeURIComponent(filter)}`, {
        credentials: "include",
        headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
      });
      if (!res.ok) throw new Error(`Cambridge answered ${res.status}`);
      entries = await res.json();
      if (!Array.isArray(entries)) throw new Error("unexpected answer");
    } catch (e) {
      console.warn("Parrot: could not read word list page", page, e);
      return page === 1 ? undefined : [...items.values()];
    }
    for (const e of entries) {
      if (!e.entryUrl) continue;
      const url = new URL(e.entryUrl, CAMBRIDGE);
      const definition = `${e.headword ?? ""} ${text(e.definition ?? "")}`.trim();
      const key = url.href + "|" + definition;
      if (!items.has(key)) items.set(key, { url: url.href, senseId: url.hash.slice(1) || undefined, definition });
    }
    onPage(items.size);
    if (entries.length < 50) break;
    await sleep(300);
  }
  return [...items.values()];
}

type Match = { draft: WordDraft; how: "exact" | "definition" | "guess" };

/** Pick the meaning on the entry page that the list item refers to. */
function matchSense(drafts: WordDraft[], item: ListItem): Match | undefined {
  if (item.senseId) {
    const byId = drafts.find((d) => d.id === item.senseId);
    if (byId) return { draft: byId, how: "exact" };
  }
  const rowText = item.definition.toLowerCase();
  const byDef = drafts.find((d) => d.definition && rowText.includes(d.definition.toLowerCase().slice(0, 40)));
  if (byDef) return { draft: byDef, how: "definition" };
  return drafts[0] && { draft: drafts[0], how: "guess" };
}

const wordFromUrl = (url: string) => decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() ?? url).replace(/-/g, " ");

/** A panel listing what went wrong, with a retry for the failed words. */
function showReport(listName: string, done: number, guessed: string[], failed: { item: ListItem; reason: string }[], retry: (items: ListItem[]) => void) {
  document.querySelector(".parrot-report")?.remove();
  const row = (f: { item: ListItem; reason: string }) => el("li", {}, el("a", { href: f.item.url, target: "_blank", rel: "noopener" }, wordFromUrl(f.item.url)), ` — ${f.reason}`);
  const panel = el(
    "div",
    { className: "parrot-report" },
    el("b", {}, `Parrot: imported ${done} into “${listName}”`),
    ...(guessed.length ? [el("p", {}, `Meaning picked by best guess (check these in the app): ${guessed.join(", ")}`)] : []),
    ...(failed.length ? [el("p", {}, "Not imported:"), el("ul", {}, ...failed.map(row)), button("parrot-retry", "Try the failed ones again", () => {
      panel.remove();
      retry(failed.map((f) => f.item));
    })] : []),
    button("parrot-close", "Close", () => panel.remove()),
  );
  document.body.append(panel);
}

/**
 * The list's name. Cambridge's page starts with hidden notices such as "Logout successful",
 * so only visible headings count; otherwise the name comes from the address
 * (/plus/wordlist/12345_my-list-name).
 */
function readListName(): string {
  const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const notice = /successful|log ?in|log ?out|sign ?(in|up)|cambridge dictionary|word lists?$/i;
  const main = document.querySelector("main, #main, .page") ?? document.body;
  for (const h of main.querySelectorAll<HTMLElement>("h1, h2, .wordlist-name")) {
    const visible = h.checkVisibility ? h.checkVisibility() : h.offsetParent !== null;
    const text = clean(h.textContent);
    if (visible && text && text.length <= 80 && !notice.test(text)) return text;
  }
  const slug = location.pathname.match(/\/plus\/wordlist\/\d+_?([^/]*)/)?.[1];
  if (slug) {
    const name = decodeURIComponent(slug).replace(/[-_]+/g, " ").trim();
    if (name) return name.charAt(0).toUpperCase() + name.slice(1);
  }
  return clean(document.title.split(/[|–-]/)[0]) || "Imported list";
}

function addImportButton() {
  let listName = readListName();
  const button = document.createElement("button");
  button.className = "parrot-import";
  button.textContent = "Import this list into Parrot";
  document.body.append(button);
  const run = async (items: ListItem[]) => {
    button.disabled = true;
    let batch: Op[] = [];
    let done = 0;
    const guessed: string[] = [];
    const failed: { item: ListItem; reason: string }[] = [];
    for (const [i, item] of items.entries()) {
      button.textContent = `Importing ${i + 1} of ${items.length}…`;
      try {
        const res = await fetch(item.url, { credentials: "include" });
        if (!res.ok) throw new Error(res.status === 404 ? "Cambridge has no page at this address" : `Cambridge answered ${res.status}`);
        const doc = new DOMParser().parseFromString(await res.text(), "text/html");
        const senses = readAllSenses(doc, item.url);
        if (!senses.length) throw new Error("no meanings found on its page (maybe a phrase or a redirect)");
        const match = matchSense(senses, item)!;
        if (match.how === "guess" && senses.length > 1) guessed.push(match.draft.headword);
        batch.push({ type: "addWord", at: new Date().toISOString(), word: await withPolish(match.draft), listName });
        done++;
      } catch (e) {
        failed.push({ item, reason: (e as Error).message || "unknown error" });
        console.warn("Parrot import failed", item, e);
      }
      if (batch.length >= 20) {
        await save(batch);
        batch = [];
      }
      await sleep(700); // be gentle with Cambridge's servers
    }
    if (batch.length) await save(batch);
    button.disabled = false;
    button.textContent = "Import this list into Parrot";
    showReport(listName, done, guessed, failed, run);
  };
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Reading the list…";
    const fetched = await fetchAllListItems((n) => (button.textContent = `Reading the list… ${n} words`));
    const onScreen = readListItems();
    // Use whichever found more: the full list from Cambridge, or the words on screen.
    const items = fetched && fetched.length >= onScreen.length ? fetched : onScreen;
    button.disabled = false;
    button.textContent = "Import this list into Parrot";
    if (!items.length) {
      toast("Parrot could not find any words on this page. Scroll to load the whole list, then try again.", true);
      return;
    }
    const partial = !fetched || fetched.length < onScreen.length;
    const split = items.length > 200 ? `\nParrot lists hold 200 words, so it will be split into ${Math.ceil(items.length / 200)} lists.` : "";
    const warn = partial ? "\n(Parrot could only read the words shown on screen. If the list is longer, scroll to the bottom first.)" : "";
    const name = prompt(`Import ${items.length} words into Parrot.${split}${warn}\n\nName of the list in Parrot:`, listName)?.trim();
    if (name) {
      listName = name;
      void run(items);
    }
  });
}

if (isEntryPage) void addSaveButtons().then(startPairing);
if (isNoEntryPage) void send<Status>({ kind: "status" }).then((s) => ((status = s), startPairing()));
if (isWordListPage) addImportButton();
