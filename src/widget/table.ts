import toneCss from "../shared/tone.css";
import tableCss from "./table.css";
import { similarProblem } from "../shared/similar.ts";
import { toneColour, toneText } from "../shared/tone.ts";
import { createToneMap } from "../shared/tonemap.ts";
import type { SimilarWord, Tone } from "../shared/types.ts";
import { type Choice, choicesText, type Draft, hasComments, startsOn, type Suggested } from "./choices.ts";

/**
 * The table of suggestions that Claude shows in the chat (see the parrot-fill-in skill). It uses the app's own tone map.
 * Nothing is saved from here: the button puts the user's choices in the message box, and Claude saves them once they are sent.
 * Built with DOM calls only, so words are never treated as HTML.
 */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
const tick = () => el("input", { type: "checkbox", checked: true });
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

function chip(tone?: Tone): HTMLElement {
  const dot = el("i");
  if (tone) dot.style.background = toneColour(tone);
  return el("span", { className: "pt-chip" }, dot, tone ? toneText(tone) : "Not placed yet");
}

/** The parts only a new word has: whether to add it, and what it is. */
function draftFields(s: Draft, n: number, draft: NonNullable<Choice["draft"]>, changed: () => void) {
  const error = el("span", { className: "pt-error" });
  const field = (key: "word" | "meaning" | "context" | "comment", label: string, placeholder = "") => {
    const long = key === "context";
    const input = long ? el("textarea", { rows: 3 }) : el("input", { type: "text" });
    Object.assign(input, { value: draft[key], placeholder, maxLength: { word: 100, meaning: 400, context: 1000, comment: 500 }[key] });
    input.dataset.shareEdit = `${key}-${n}`;
    input.setAttribute("aria-label", `${label} for ${s.word}`);
    input.oninput = () => {
      draft[key] = clean(input.value);
      error.textContent = "";
      changed();
    };
    return { input, row: el("div", { className: "pt-row" }, el("span", { textContent: label }), input) };
  };
  const word = field("word", "Word");
  const meaning = field("meaning", "Meaning");
  const comment = field("comment", "Tell Claude", "Anything I got wrong? e.g. “I meant the noun”");
  const context = field("context", "Context", "Where you met it");
  if (s.clue) context.row.append(el("span", { className: "pt-muted pt-clue", textContent: `To jog your memory: ${s.clue}` }));
  const on = Object.assign(tick(), { checked: draft.on });
  const head = el("p", {}, el("label", {}, on, el("b", { textContent: ` ${n}. ${s.word}` })), el("span", { className: "pt-muted", textContent: s.pos ? ` ${s.pos}` : "" }));
  const known = s.known ? [el("p", { className: "pt-unsure", textContent: `Already in Parrot: ${s.known}. Tick it if this is another meaning.` })] : [];
  const details = el("div", { hidden: !draft.on });
  on.onchange = () => {
    draft.on = on.checked;
    details.hidden = !draft.on;
    changed();
  };
  const valid = () => {
    if (!draft.on || (draft.word && draft.meaning)) return true;
    error.textContent = "A word needs its name and a meaning. To skip it, untick it.";
    (draft.word ? meaning : word).input.focus();
    return false;
  };
  return { head: [head, ...known], details, before: [word.row, meaning.row, error], after: [context.row], comment: comment.row, valid };
}

function wordRow(s: Suggested, n: number, open: boolean, changed: () => void, isDraft: boolean, saved?: Choice): { row: HTMLElement; choice: Choice; valid(): boolean; read(): void } {
  const choice: Choice = {
    polish: s.polish,
    tone: s.formality === undefined || s.attitude === undefined ? undefined : { formality: s.formality, attitude: s.attitude },
    polishOn: !!s.polish,
    toneOn: s.formality !== undefined && s.attitude !== undefined,
    similar: (s.similar ?? []).map((w) => ({ ...w, on: true })),
  };
  const d: Draft = s;
  if (isDraft) choice.draft = { on: startsOn(d), word: d.word, meaning: d.meaning, context: d.context ?? "", comment: "" };
  if (saved) Object.assign(choice, structuredClone(saved));
  const fields = choice.draft && draftFields(d, n, choice.draft, changed);
  let mapOpen = open;
  let adding: { word: string; note: string; tone?: Tone } | undefined;

  const error = el("span", { className: "pt-error" });
  const polishOn = Object.assign(tick(), { checked: choice.polishOn });
  const polish = el("input", { type: "text", value: choice.polish ?? "", maxLength: 200 });
  polish.dataset.shareEdit = `polish-${n}`;
  polish.setAttribute("aria-label", `Polish for ${s.word}`);
  polish.oninput = () => {
    choice.polish = clean(polish.value);
    choice.polishOn = polishOn.checked = true;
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
    const toggle = el("button", { type: "button", className: "pt-link", textContent: mapOpen ? "Close map" : "Show map" });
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
      return el("label", {}, on, el("small", { textContent: `${i + 1}` }), el("b", { textContent: w.word }), chip(w), el("span", { className: "pt-muted", textContent: w.mine ? w.note || "yours" : w.note }));
    });
    const add = el("button", { type: "button", className: "pt-link", textContent: "+ Add a similar word" });
    add.onclick = () => {
      adding = { word: "", note: "" };
      drawForm();
      formSlot.querySelector("input")!.focus();
    };
    similarSlot.replaceChildren(...rows, add);
  };
  const drawForm = () => {
    if (!adding) return formSlot.replaceChildren();
    const draft = adding;
    const word = el("input", { type: "text", maxLength: 60, placeholder: `Word or phrase close to “${s.word}”` });
    const note = el("input", { type: "text", maxLength: 200, placeholder: "How is it different? (optional)" });
    word.setAttribute("aria-label", "Similar word");
    note.setAttribute("aria-label", "How it differs");
    const problem = el("span", { className: "pt-error" });
    const where = el("span", {}, "Click the map where it belongs.");
    word.oninput = () => {
      draft.word = word.value;
      problem.textContent = "";
    };
    note.oninput = () => (draft.note = note.value);
    const save = el("button", { type: "button", textContent: "Add" });
    save.onclick = () => {
      const why = similarProblem(clean(draft.word), s.word, choice.similar, draft.tone);
      if (why || !draft.tone) return void (problem.textContent = why ?? "");
      const mine: SimilarWord = { word: clean(draft.word), note: clean(draft.note), ...draft.tone, mine: true };
      choice.similar.push({ ...mine, on: true });
      adding = undefined;
      drawForm();
      drawSimilar();
      drawMap();
      changed();
    };
    const cancel = el("button", { type: "button", className: "pt-link", textContent: "Cancel" });
    cancel.onclick = () => {
      adding = undefined;
      drawForm();
    };
    const map = createToneMap({
      headword: "Similar word",
      tone: {},
      neighbours: choice.tone ? [{ text: s.word, tone: choice.tone }] : [],
      onChange: (tone) => {
        draft.tone = tone;
        problem.textContent = "";
        where.replaceChildren(chip(tone));
      },
    });
    formSlot.replaceChildren(el("div", { className: "pt-form" }, word, note, where, map, problem, el("div", { className: "pt-value" }, save, cancel)));
  };

  drawChip();
  drawMap();
  drawSimilar();
  const values = [
    el("div", { className: "pt-row" }, el("label", {}, polishOn, "Polish"), el("div", { className: "pt-value" }, polish, error)),
    el("div", { className: "pt-row" }, el("label", {}, toneOn, "Tone"), place, mapSlot),
    el("div", { className: "pt-row" }, el("span", { textContent: "Similar" }), similarSlot, formSlot),
  ];
  const unsure = s.unsure ? [el("p", { className: "pt-unsure", textContent: `Not sure: ${s.unsure}` })] : [];
  const row = el("section", { className: "pt-word" });
  if (fields) {
    fields.details.append(...unsure, ...fields.before, ...fields.after, ...values);
    row.append(...fields.head, fields.details, fields.comment);
  } else row.append(el("p", {}, el("b", { textContent: `${n}. ${s.word}` }), el("span", { className: "pt-muted", textContent: ` ${s.meaning}` })), ...unsure, ...values);
  const valid = () => {
    if (fields && !fields.valid()) return false;
    if (choice.draft && !choice.draft.on) return true;
    if (adding?.word.trim()) {
      formSlot.querySelector(".pt-error")!.textContent = "Add this word or cancel it first.";
      formSlot.scrollIntoView({ block: "center" });
      return false;
    }
    if (!choice.polishOn || choice.polish) return true;
    error.textContent = "Type a translation, or untick Polish.";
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

/** For the page in the right panel (src/panel), which has no message box to write in. */
interface Options {
  buttonText?: string;
  /** What the user had chosen before the page was closed. */
  saved?: Choice[];
  onChange?(choices: Choice[]): void;
}

/** Values for words that are already saved. */
export const show = (root: HTMLElement, list: string, words: Suggested[], send: (text: string) => void, options: Options = {}) => table(root, list, words, send, false, options);
/** New words from a transcript, before they go to the scratch list. */
export const showDrafts = (root: HTMLElement, source: string, words: Draft[], send: (text: string) => void, options: Options = {}) => table(root, source, words, send, true, options);

function table(root: HTMLElement, list: string, words: Suggested[], send: (text: string) => void, isDraft: boolean, options: Options) {
  const count = el("span", { className: "pt-muted" });
  count.setAttribute("aria-live", "polite");
  const rows: ReturnType<typeof wordRow>[] = [];
  const button = el("button", { type: "button" });
  const changed = () => {
    button.textContent = hasComments(rows.map((r) => r.choice)) ? "Ask Claude to correct them and show me again ↗" : (options.buttonText ?? "Put my choices in the message box ↗");
    const n = choicesText(list, words, rows.map((r) => r.choice)).split("\n").length - 1;
    count.textContent = n ? `${n} ${n === 1 ? "word" : "words"} changed by you` : "No changes yet";
    options.onChange?.(rows.map((r) => r.choice));
  };
  const first = isDraft ? words.findIndex(startsOn) : 0; // its map is open, to show there is one
  words.forEach((w, i) => rows.push(wordRow(w, i + 1, i === first, changed, isDraft, options.saved?.[i])));
  button.onclick = () => {
    // Text can get into a field without an input event (the chat may put it back after a reload), so read them all again.
    for (const r of rows) r.read();
    if (rows.every((r) => r.valid())) send(choicesText(list, words, rows.map((r) => r.choice)));
  };
  root.classList.add("parrot-table");
  root.replaceChildren(el("style", { textContent: toneCss + tableCss }), ...rows.map((r) => r.row), el("div", { className: "pt-send" }, button, count));
  changed();
}
