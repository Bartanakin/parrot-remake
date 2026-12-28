import toneCss from "../shared/tone.css";
import tableCss from "./table.css";
import { type Choice, choicesText, type Draft, hasComments, startsOn, type Suggested } from "./choices.ts";
import { el, type Kind, wordRow } from "./row.ts";

/**
 * The table of suggestions that Claude shows in the chat (see the parrot-fill-in skill). It uses the app's own tone map.
 * Nothing is saved from here: the button puts the user's choices in the message box, and Claude saves them once they are sent.
 */

/** For the page in the right panel (plugin/panel), which has no message box to write in. */
interface Options {
  buttonText?: string;
  /** What the user had chosen before the page was closed. */
  saved?: Choice[];
  onChange?(choices: Choice[]): void;
}

/** Values for words that are already saved. */
export const show = (root: HTMLElement, list: string, words: Suggested[], send: (text: string) => void, options: Options = {}) => table(root, list, words, send, "fill", options);
/** New words from a transcript, before they go to the scratch list. */
export const showDrafts = (root: HTMLElement, source: string, words: Draft[], send: (text: string) => void, options: Options = {}) => table(root, source, words, send, "drafts", options);
/** Words Claude has already put on the scratch list, to correct them there. */
export const showSaved = (root: HTMLElement, source: string, words: Draft[], send: (text: string) => void, options: Options = {}) =>
  table(root, source, words.map((w) => ({ ...w, on: true })), send, "saved", options);

function table(root: HTMLElement, list: string, words: Suggested[], send: (text: string) => void, kind: Kind, options: Options) {
  const count = el("span", { className: "pt-muted" });
  count.setAttribute("aria-live", "polite");
  const rows: ReturnType<typeof wordRow>[] = [];
  const button = el("button", { type: "button" });
  const text = () => choicesText(list, words, rows.map((r) => r.choice), kind === "saved");
  const changed = () => {
    button.textContent = hasComments(rows.map((r) => r.choice)) ? "Ask Claude to correct them and show me again ↗" : (options.buttonText ?? "Put my choices in the message box ↗");
    const n = text().split("\n").length - 1;
    count.textContent = n ? `${n} ${n === 1 ? "word" : "words"} changed by you` : "No changes yet";
    options.onChange?.(rows.map((r) => r.choice));
  };
  const first = kind === "fill" ? 0 : words.findIndex(startsOn); // its map is open, to show there is one
  words.forEach((w, i) => rows.push(wordRow(w, i + 1, i === first, changed, kind, options.saved?.[i])));
  button.onclick = () => {
    // Text can get into a field without an input event (the chat may put it back after a reload), so read them all again.
    for (const r of rows) r.read();
    if (rows.every((r) => r.valid())) send(text());
  };
  root.classList.add("parrot-table");
  root.replaceChildren(el("style", { textContent: toneCss + tableCss }), ...rows.map((r) => r.row), el("div", { className: "pt-send" }, button, count));
  changed();
}
