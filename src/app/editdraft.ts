import { sameEntry } from "../shared/drafts.ts";
import { sameWord } from "../shared/similar.ts";
import { toneOf } from "../shared/tone.ts";
import type { ScratchItem, Store } from "../shared/types.ts";
import { editedItem } from "../widget/choices.ts";
import { el, wordRow } from "../widget/row.ts";

/** Parrot's Edit screen for a word on the scratch list: the same row as in Claude's table. It is kept here, so redrawing the page doesn't lose what you typed. */
let open: { item: ScratchItem; row: ReturnType<typeof wordRow>; root: HTMLElement } | undefined;

export function openEditor(item: ScratchItem, store: Store) {
  const { draft: d, text, note } = item;
  const known = Object.values(store.words).filter((w) => sameEntry(w.headword, text)).map((w) => w.definition).join(" · ");
  const word = { word: text, note, known, meaning: d?.meaning ?? "", pos: d?.pos, polish: d?.polish, context: d?.context, unsure: d?.unsure, similar: d?.similar, formality: d?.tone?.formality, attitude: d?.tone?.attitude };
  const row = wordRow(word, 1, false, () => {}, "saved", undefined, {
    placeOf(name) {
      const found = Object.values(store.words).find((w) => sameWord(w.headword, name));
      const { formality, attitude } = found ? toneOf(found) : {};
      return formality === undefined || attitude === undefined ? undefined : { formality, attitude };
    },
  });
  open = { item, row, root: el("div", { className: "parrot-table" }, row.row) };
}

export const showEditor = (slot: Element | null) => void (open && slot?.append(open.root));
/** Then the page must not be redrawn, or you would lose your place in the text. */
export const isTypingInEditor = () => !!open?.root.contains(document.activeElement);

/** What to save, or nothing if something is missing: the row says what. */
export function editorResult(): ScratchItem | undefined {
  open?.row.read();
  return open?.row.valid() ? editedItem(open.item, open.row.choice) : undefined;
}
