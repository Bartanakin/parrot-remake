import toneCss from "../shared/tone.css";
import tableCss from "./table.css";
import { type Choice, choicesText, type Draft, hasComments, startsOn, type Suggested } from "./choices.ts";
import { el, wordRow } from "./row.ts";

/**
 * The table of suggestions that Claude shows in the chat (see the parrot-fill-in skill). It uses the app's own tone map.
 * Nothing is saved from here: the button puts the user's choices in the message box, and Claude saves them once they are sent.
 */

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
