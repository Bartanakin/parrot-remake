import type { Picture } from "../shared/cambridge.ts";
import { toDataUrl } from "../shared/image.ts";
import { similarProblem } from "../shared/similar.ts";
import { toneColour, toneText } from "../shared/tone.ts";
import { createToneMap } from "../shared/tonemap.ts";
import type { Photo, SimilarWord, Tone } from "../shared/types.ts";
import { button, el } from "./dom.ts";
import { type PhotoResult, send } from "./messages.ts";

/** The parts of the save form that match the app's card: similar words and photos. Nothing is saved until the form is. */

export function similarField(headword: string, start: SimilarWord[], wordTone: () => Partial<Tone>, onChange: () => void) {
  let words = [...start];
  /** n: the one being changed; none: a new one. */
  let editing: { n?: number; word: HTMLInputElement; note: HTMLInputElement; tone?: Tone; problem: HTMLElement } | undefined;
  const root = el("div");

  const close = () => {
    editing = undefined;
    draw();
  };

  /** Adds what is typed. False: something is still missing, and the form says what. */
  function add(): boolean {
    if (!editing) return true;
    const { n, tone } = editing;
    const word = editing.word.value.replace(/\s+/g, " ").trim();
    const problem = similarProblem(word, headword, words.filter((_, i) => i !== n), tone);
    if (problem || !tone) {
      editing.problem.textContent = `⚠ ${problem}`;
      return false;
    }
    const saved: SimilarWord = { word, note: editing.note.value.replace(/\s+/g, " ").trim(), formality: tone.formality, attitude: tone.attitude, mine: true };
    words = n === undefined ? [...words, saved] : words.map((s, i) => (i === n ? saved : s));
    close();
    onChange();
    return true;
  }

  function open(n?: number) {
    const s = n === undefined ? undefined : words[n];
    const { formality, attitude } = wordTone();
    const status = el("small", { textContent: s ? toneText(s) : "Click the map where it belongs." });
    const e: NonNullable<typeof editing> = {
      n,
      word: el("input", { className: "parrot-field", value: s?.word ?? "", maxLength: 60, placeholder: `Word or phrase close to “${headword}”` }),
      note: el("input", { className: "parrot-field", value: s?.note ?? "", maxLength: 200, placeholder: "How is it different? (optional)" }),
      tone: s && { formality: s.formality, attitude: s.attitude },
      problem: el("div", { className: "parrot-problem" }),
    };
    e.word.setAttribute("aria-label", "Similar word");
    e.note.setAttribute("aria-label", "How it differs");
    const clear = () => (e.problem.textContent = "");
    e.word.addEventListener("input", clear);
    editing = e;
    const map = createToneMap({
      headword: s?.word ?? "Similar word",
      tone: e.tone ?? {},
      neighbours: formality === undefined || attitude === undefined ? [] : [{ text: headword, tone: { formality, attitude } }],
      onChange: (tone) => {
        e.tone = tone;
        status.textContent = toneText(tone);
        clear();
      },
    });
    const form = el(
      "div",
      { className: "parrot-similar-form" },
      e.word,
      e.note,
      map,
      status,
      e.problem,
      el("div", { className: "parrot-actions" }, button("parrot-primary", n === undefined ? "Add" : "Done", add), button("parrot-secondary", "Cancel", close)),
    );
    // Enter and Escape belong to this small form here, not to the whole one.
    form.addEventListener("keydown", (k) => {
      if (k.key !== "Enter" && k.key !== "Escape") return;
      if (k.key === "Enter" && (k.isComposing || (k.target as HTMLElement).tagName === "BUTTON")) return;
      k.preventDefault();
      k.stopPropagation();
      if (k.key === "Enter") add();
      else close();
    });
    draw(form);
    e.word.focus();
  }

  function draw(form?: HTMLElement) {
    const rows = words.map((s, i) => {
      const mark = el("i", { textContent: String(i + 1) });
      mark.style.background = toneColour(s);
      return el(
        "li",
        {},
        mark,
        el("div", {}, el("b", { textContent: s.word }), " ", el("small", { textContent: `${toneText(s)}${s.mine ? "" : " · AI suggestion"}` }), ...(s.note ? [el("br"), s.note] : [])),
        button("parrot-link", "✎", () => open(i), `Edit ${s.word}`),
        button("parrot-link", "✕", () => {
          words = words.filter((_, j) => j !== i);
          close();
          onChange();
        }, `Remove ${s.word}`),
      );
    });
    root.replaceChildren(el("ul", { className: "parrot-similar" }, ...rows), form ?? button("parrot-link", "＋ Add a similar word", () => open()));
  }
  draw();

  return {
    el: root,
    value: () => words,
    /** Before saving: an empty small form is dropped, a filled one is added. */
    finish: () => (editing?.word.value.trim() ? add() : true),
  };
}

async function download(p: Picture): Promise<string> {
  for (const url of [p.full, p.thumb]) {
    const blob = await fetch(url, { credentials: "include" }).then((r) => (r.ok ? r.blob() : undefined)).catch(() => undefined);
    if (blob?.type.startsWith("image/")) return toDataUrl(blob);
  }
  throw new Error("Couldn't get Cambridge's picture.");
}

export function photoField(saved: Photo[], picture: Picture | undefined, usePicture: boolean) {
  const removed = new Set<string>();
  let added: { url: string }[] = [];
  let loading: Promise<void> | undefined;
  let offered = !!picture;
  const urls = new Map<string, string | undefined>();
  const strip = el("div", { className: "parrot-photos" });
  const problem = el("div", { className: "parrot-problem" });
  const file = el("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
  const buttons = el("div", { className: "parrot-photo-buttons" });

  function figure(url: string | undefined, text: string, remove: () => void) {
    return el("figure", {}, url ? el("img", { src: url, alt: "" }) : text, button("", "✕", remove, "Remove this photo"));
  }

  function draw() {
    strip.replaceChildren(
      ...saved.filter((p) => !removed.has(p.id)).map((p) =>
        figure(urls.get(p.id), urls.has(p.id) ? "Can't load this photo" : "Loading…", () => {
          removed.add(p.id);
          draw();
        }),
      ),
      ...added.map((a) =>
        figure(a.url, "", () => {
          added = added.filter((x) => x !== a);
          draw();
        }),
      ),
    );
    buttons.replaceChildren(
      button("parrot-secondary", "📷 Add photo", () => file.click()),
      ...(offered ? [button("parrot-secondary", loading ? "Getting the picture…" : "🖼 Use Cambridge's picture", takePicture)] : []),
      el("small", { className: "parrot-keys", textContent: "or press Ctrl+V here" }),
    );
  }

  function takePicture() {
    if (!picture || loading) return;
    problem.textContent = "";
    loading = download(picture)
      .then((url) => {
        const item = { url };
        added.push(item);
        offered = false;
      })
      .catch((e) => {
        problem.textContent = `⚠ ${(e as Error).message} You can add it yourself: right-click it → Copy Image, then Ctrl+V here.`;
      })
      .finally(() => {
        loading = undefined;
        draw();
      });
    draw();
  }

  async function addFiles(files: File[]) {
    problem.textContent = "";
    for (const f of files) {
      if (f.type.startsWith("image/")) added.push({ url: await toDataUrl(f) });
      else problem.textContent = `⚠ “${f.name}” isn't a picture.`;
    }
    draw();
  }
  file.addEventListener("change", () => {
    const files = [...(file.files ?? [])];
    file.value = "";
    void addFiles(files);
  });

  for (const p of saved) {
    void send<PhotoResult>({ kind: "photo", id: p.id }).then(({ url }) => {
      urls.set(p.id, url);
      draw();
    });
  }
  draw();
  if (usePicture) takePicture();

  return {
    el: el("div", {}, strip, buttons, problem, file),
    busy: () => !!loading,
    /** The new ones, waiting for Cambridge's picture if it's still on its way. */
    images: async () => {
      await loading;
      return added.map((a) => a.url);
    },
    removed: () => [...removed],
    paste: (e: ClipboardEvent) => {
      const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (!images.length) return;
      e.preventDefault();
      void addFiles(images);
    },
  };
}
