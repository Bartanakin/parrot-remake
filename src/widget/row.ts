import { tr } from "../shared/i18n.ts";
import { similarProblem } from "../shared/similar.ts";
import { toneColour, toneText } from "../shared/tone.ts";
import { createToneMap } from "../shared/tonemap.ts";
import type { SimilarWord, Tone } from "../shared/types.ts";
import { type Choice, type Draft, startsOn, type Suggested } from "./choices.ts";

/**
 * One word with everything about it that can be changed. The table in Claude's chat, the right panel and Parrot's Edit screen all use it.
 * Built with DOM calls only, so words are never treated as HTML. Texts in tr() are also shown in the app, so they need a Polish version.
 */

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
const tick = () => el("input", { type: "checkbox", checked: true });
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

function chip(tone?: Tone): HTMLElement {
  const dot = el("i");
  if (tone) dot.style.background = toneColour(tone);
  return el("span", { className: "pt-chip" }, dot, tone ? toneText(tone) : tr("Not placed yet"));
}

/** Parrot's own Edit screen: there is one word, nothing to tick or to tell Claude, and the note and part of speech can change too. */
export interface InApp {
  /** Where a word is on the map, if Parrot has it. */
  placeOf(word: string): Tone | undefined;
}

/** fill: values for cards. drafts: new words, to tick. saved: words Claude has put on the scratch list already, so there is nothing to tick. */
export type Kind = "fill" | "drafts" | "saved";

/** The parts only a new word has: whether to add it, and what it is. */
function draftFields(s: Draft, n: number, draft: NonNullable<Choice["draft"]>, changed: () => void, inApp: boolean, saved: boolean, needsMeaning: () => boolean) {
  const error = el("span", { className: "pt-error" });
  const field = (key: "word" | "meaning" | "context" | "comment" | "note" | "pos", label: string, placeholder = "") => {
    const long = key === "context";
    const input = long ? el("textarea", { rows: 3 }) : el("input", { type: "text" });
    Object.assign(input, { value: draft[key] ?? "", placeholder, maxLength: { word: 100, meaning: 400, context: 1000, comment: 500, note: 500, pos: 40 }[key] });
    input.dataset.shareEdit = `${key}-${n}`;
    input.setAttribute("aria-label", tr("{field} for {word}", { field: label, word: s.word }));
    input.oninput = () => {
      draft[key] = clean(input.value);
      error.textContent = "";
      changed();
    };
    return { input, row: el("div", { className: "pt-row" }, el("span", { textContent: label }), input) };
  };
  const word = field("word", tr("Word"));
  const meaning = field("meaning", tr("Meaning"));
  const comment = field("comment", "Tell Claude", "Anything I got wrong? e.g. “I meant the noun”");
  const context = field("context", tr("Context"), tr("Where you met it"));
  if (s.clue) context.row.append(el("span", { className: "pt-muted pt-clue", textContent: `To jog your memory: ${s.clue}` }));
  const on = Object.assign(tick(), { checked: draft.on });
  const head = el("p", {}, el("label", {}, ...(saved ? [] : [on]), el("b", { textContent: ` ${n}. ${s.word}` })), el("span", { className: "pt-muted", textContent: s.pos ? ` ${s.pos}` : "" }));
  const known = s.known ? [el("p", { className: "pt-unsure", textContent: `Already in Parrot: ${s.known}.${saved ? "" : " Tick it if this is another meaning."}` })] : [];
  const details = el("div", { hidden: !draft.on });
  on.onchange = () => {
    draft.on = on.checked;
    details.hidden = !draft.on;
    changed();
  };
  const valid = () => {
    if (!draft.on || (draft.word && (draft.meaning || !needsMeaning()))) return true;
    error.textContent = inApp ? tr("Write the word and its meaning.") : "A word needs its name and a meaning. To skip it, untick it.";
    (draft.word ? meaning : word).input.focus();
    return false;
  };
  if (inApp) {
    const have = s.known ? [el("p", { className: "pt-unsure", textContent: tr("Already in Parrot: {meanings}.", { meanings: s.known }) })] : [];
    return { head: have, details, before: [word.row, field("note", tr("Note")).row, meaning.row, error, field("pos", tr("Part of speech")).row], after: [context.row], comment: "", valid };
  }
  return { head: [head, ...known], details, before: [word.row, meaning.row, error], after: [context.row], comment: comment.row, valid };
}

export function wordRow(s: Suggested, n: number, open: boolean, changed: () => void, kind: Kind, saved?: Choice, app?: InApp): { row: HTMLElement; choice: Choice; valid(): boolean; read(): void } {
  const choice: Choice = {
    polish: s.polish,
    tone: s.formality === undefined || s.attitude === undefined ? undefined : { formality: s.formality, attitude: s.attitude },
    polishOn: !!s.polish,
    toneOn: s.formality !== undefined && s.attitude !== undefined,
    similar: (s.similar ?? []).map((w) => ({ ...w, on: true })),
  };
  const d: Draft = s;
  if (kind !== "fill") choice.draft = { on: startsOn(d), word: d.word, meaning: d.meaning, context: d.context ?? "", comment: "" };
  if (app) Object.assign(choice.draft!, { on: true, note: d.note ?? "", pos: d.pos ?? "" });
  if (saved) Object.assign(choice, structuredClone(saved));
  // A note you jotted down may stay without a meaning, but not once you fill in anything else.
  const needsMeaning = () => !app || !!s.meaning || !!(choice.draft!.context || choice.draft!.pos || choice.polishOn || choice.toneOn || choice.similar.some((w) => w.on));
  const fields = choice.draft && draftFields(d, n, choice.draft, changed, !!app, kind === "saved", needsMeaning);
  let mapOpen = open;
  /** The similar word being added, or changed (n is its place). */
  let adding: { n?: number; word: string; note: string; tone?: Tone; copied?: boolean } | undefined;

  const error = el("span", { className: "pt-error" });
  const polishOn = Object.assign(tick(), { checked: choice.polishOn });
  const polish = el("input", { type: "text", value: choice.polish ?? "", maxLength: 200 });
  polish.dataset.shareEdit = `polish-${n}`;
  polish.setAttribute("aria-label", tr("{field} for {word}", { field: tr("Polish"), word: s.word }));
  polish.oninput = () => {
    choice.polish = clean(polish.value);
    choice.polishOn = polishOn.checked = !!choice.polish;
    error.textContent = "";
    changed();
  };
  polishOn.onchange = () => {
    choice.polishOn = polishOn.checked;
    error.textContent = "";
    changed();
  };

  const toneOn = Object.assign(tick(), { checked: choice.toneOn });
  toneOn.onchange = () => {
    choice.toneOn = toneOn.checked && !!choice.tone;
    toneOn.checked = choice.toneOn;
    changed();
  };
  const place = el("span", { className: "pt-value" });
  const mapSlot = el("div", { className: "pt-wide" });
  const similarSlot = el("div", { className: "pt-value pt-list" });
  const formSlot = el("div", { className: "pt-wide" });

  const drawChip = () => {
    const toggle = el("button", { type: "button", className: "pt-link", textContent: mapOpen ? tr("Close map") : tr("Show map") });
    toggle.setAttribute("aria-expanded", String(mapOpen));
    toggle.onclick = () => {
      mapOpen = !mapOpen;
      drawChip();
      drawMap();
      place.querySelector("button")!.focus();
    };
    place.replaceChildren(chip(choice.tone), toggle);
  };
  const drawMap = () =>
    mapSlot.replaceChildren(
      ...(mapOpen
        ? [
            createToneMap({
              headword: s.word,
              tone: choice.tone ?? {},
              neighbours: choice.similar.flatMap((w, i) => (w.on ? [{ text: w.word, tone: w, number: i + 1 }] : [])),
              onChange: (tone) => {
                choice.tone = tone;
                choice.toneOn = toneOn.checked = true;
                drawChip(); // the map stays, so its dot keeps the focus for the arrow keys
                changed();
              },
            }),
          ]
        : []),
    );
  const drawSimilar = () => {
    const rows = choice.similar.map((w, i) => {
      const on = Object.assign(tick(), { checked: w.on });
      on.onchange = () => {
        w.on = on.checked;
        drawMap();
        changed();
      };
      const change = el("button", { type: "button", className: "pt-link", textContent: tr("Change") });
      change.setAttribute("aria-label", tr("Change {word}", { word: w.word }));
      change.onclick = () => openForm({ n: i, word: w.word, note: w.note, tone: { formality: w.formality, attitude: w.attitude } });
      const label = el("label", {}, on, el("small", { textContent: `${i + 1}` }), el("b", { textContent: w.word }), chip(w), el("span", { className: "pt-muted", textContent: w.mine ? w.note || tr("yours") : w.note }));
      return el("div", { className: "pt-similar" }, label, change);
    });
    const add = el("button", { type: "button", className: "pt-link", textContent: `+ ${tr("Add a similar word")}` });
    add.onclick = () => openForm({ word: "", note: "" });
    similarSlot.replaceChildren(...rows, add);
  };
  const openForm = (next: NonNullable<typeof adding>) => {
    adding = next;
    drawForm();
    formSlot.querySelector("input")!.focus();
  };
  const drawForm = () => {
    if (!adding) return formSlot.replaceChildren();
    const draft = adding;
    const word = el("input", { type: "text", value: draft.word, maxLength: 60, placeholder: tr("Word or phrase close to “{word}”", { word: s.word }) });
    const note = el("input", { type: "text", value: draft.note, maxLength: 200, placeholder: tr("How is it different? (optional)") });
    word.setAttribute("aria-label", tr("Similar word"));
    note.setAttribute("aria-label", tr("How it differs"));
    const problem = el("span", { className: "pt-error" });
    const where = el("span");
    const mapHere = el("div");
    const drawPlace = () => where.replaceChildren(draft.tone ? chip(draft.tone) : tr("Click the map where it belongs."), draft.copied ? ` ${tr("(as on its own card)")}` : "");
    const drawFormMap = () =>
      mapHere.replaceChildren(
        createToneMap({
          headword: tr("Similar word"),
          tone: draft.tone ?? {},
          neighbours: choice.tone ? [{ text: s.word, tone: choice.tone }] : [],
          onChange: (tone) => {
            draft.tone = tone;
            draft.copied = false;
            problem.textContent = "";
            drawPlace();
          },
        }),
      );
    word.oninput = () => {
      draft.word = word.value;
      problem.textContent = "";
      // Already in Parrot with a place on the map? Then start from that, unless you placed it yourself.
      const known = !draft.tone || draft.copied ? app?.placeOf(clean(word.value)) : undefined;
      if (known || draft.copied) {
        draft.tone = known;
        draft.copied = !!known;
        drawPlace();
        drawFormMap();
      }
    };
    note.oninput = () => (draft.note = note.value);
    const save = el("button", { type: "button", textContent: draft.n === undefined ? tr("Add") : tr("Done") });
    save.onclick = () => {
      const why = similarProblem(clean(draft.word), s.word, choice.similar.filter((_, i) => i !== draft.n), draft.tone);
      if (why || !draft.tone) return void (problem.textContent = why ?? "");
      const mine: SimilarWord = { word: clean(draft.word), note: clean(draft.note), ...draft.tone, mine: true };
      if (draft.n === undefined) choice.similar.push({ ...mine, on: true });
      else choice.similar[draft.n] = { ...mine, on: true };
      adding = undefined;
      drawForm();
      drawSimilar();
      drawMap();
      changed();
    };
    const cancel = el("button", { type: "button", className: "pt-link", textContent: tr("Cancel") });
    cancel.onclick = () => {
      adding = undefined;
      drawForm();
    };
    drawPlace();
    drawFormMap();
    formSlot.replaceChildren(el("div", { className: "pt-form" }, word, note, where, mapHere, problem, el("div", { className: "pt-value" }, save, cancel)));
  };

  drawChip();
  drawMap();
  drawSimilar();
  const values = [
    el("div", { className: "pt-row" }, el("label", {}, polishOn, tr("Polish")), el("div", { className: "pt-value" }, polish, error)),
    el("div", { className: "pt-row" }, el("label", {}, toneOn, tr("Tone")), place, mapSlot),
    el("div", { className: "pt-row" }, el("span", { textContent: tr("Similar") }), similarSlot, formSlot),
  ];
  const unsure = s.unsure ? [el("p", { className: "pt-unsure", textContent: `${app ? tr("Check this one:") : "Not sure:"} ${s.unsure}` })] : [];
  const row = el("section", { className: "pt-word" });
  if (fields) {
    fields.details.append(...unsure, ...fields.before, ...fields.after, ...values);
    row.append(...fields.head, fields.details, fields.comment);
  } else row.append(el("p", {}, el("b", { textContent: `${n}. ${s.word}` }), el("span", { className: "pt-muted", textContent: ` ${s.meaning}` })), ...unsure, ...values);
  const valid = () => {
    if (fields && !fields.valid()) return false;
    if (choice.draft && !choice.draft.on) return true;
    if (adding?.word.trim()) {
      formSlot.querySelector(".pt-error")!.textContent = tr("Add this word or cancel it first.");
      formSlot.scrollIntoView({ block: "center" });
      return false;
    }
    if (!choice.polishOn || choice.polish) return true;
    error.textContent = tr("Type a translation, or untick Polish.");
    polish.focus();
    return false;
  };
  const typed = new Map<HTMLInputElement | HTMLTextAreaElement, string>();
  const fieldsNow = () => row.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-share-edit]");
  for (const f of fieldsNow()) {
    typed.set(f, f.value);
    f.addEventListener("input", () => typed.set(f, f.value));
  }
  const read = () => {
    for (const f of fieldsNow()) if (typed.get(f) !== f.value) f.dispatchEvent(new Event("input"));
  };
  return { row, choice, valid, read };
}
