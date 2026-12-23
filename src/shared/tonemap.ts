import { ATTITUDE, clampTone, FORMALITY, isPlaced, levelCentre, levelOf, toneColour, toneText } from "./tone.ts";
import { language, msg, tr } from "./i18n.ts";
import type { Tone } from "./types.ts";

/**
 * The tone map: a coloured plane with two axes, used by the app and the Cambridge save form.
 * Built with DOM calls only (no innerHTML), so words are never treated as HTML.
 */

const STEP = 0.05;
/** The outer edge is a little beyond ±1, so a dot at the very end isn't cut off. */
const toPercent = (v: number) => 50 + v * 46;
const fromFraction = (f: number) => clampTone((f - 0.5) / 0.46);

export interface Neighbour {
  text: string;
  tone: Tone;
  /** Similar words get a number, matching the list under the map, and are always shown. */
  number?: number;
  /** Always shown, e.g. the saved word while you place a similar one. */
  pinned?: boolean;
}

type Label = "above" | "below" | "right" | "left" | "none";

export interface ToneMapOptions {
  headword: string;
  tone: Partial<Tone>;
  neighbours?: Neighbour[];
  onChange(tone: Tone): void;
}

let dragging = false;
/** True while a dot is being dragged: the app must not redraw the screen then. */
export const isDraggingTone = () => dragging;

function node(tag: string, className: string, text = ""): HTMLElement {
  const n = document.createElement(tag);
  n.className = className;
  n.textContent = text;
  return n;
}

function place(n: HTMLElement, t: Partial<Tone>) {
  if (t.formality !== undefined) n.style.left = `${toPercent(t.formality)}%`;
  if (t.attitude !== undefined) n.style.top = `${toPercent(-t.attitude)}%`;
}

/** The Polish names of formality are too long for one line on a phone (see tone.css). */
const isLow = (i: number) => language() === "pl" && i % 2 === 1;

/** Which words to show, and where each one's text fits without covering the others, the dot or the axis labels. */
function layOut(tone: Partial<Tone>, all: Neighbour[]): [Neighbour, Label][] {
  const here: Tone = { formality: tone.formality ?? 0, attitude: tone.attitude ?? 0 };
  // Without a place of its own, a word has no "nearest" words from the list, only similar ones.
  if (tone.formality === undefined || tone.attitude === undefined) all = all.filter((n) => n.number || n.pinned);
  // Measured on a narrow phone; on a wider map there is only more room.
  const W = 320;
  const H = 280;
  const width = (text: string) => text.length * 6.6 + 4;
  type Box = [x: number, y: number, w: number, h: number];
  const at = (t: Tone, w: number, h: number, dx = 0, dy = 0): Box => [(toPercent(t.formality) / 100) * W - w / 2 + dx, (toPercent(-t.attitude) / 100) * H - h / 2 + dy, w, h];
  const taken: Box[] = [at(here, 28, 28)];
  // Lowered names can be on either line, so both are kept free.
  FORMALITY.forEach((l, i) => taken.push(at({ formality: levelCentre(i), attitude: 0 }, width(tr(l)), isLow(i) ? 30 : 15, 0, isLow(i) ? 18.5 : 11)));
  // "Neutral" sits above the line, the others beside their point.
  ATTITUDE.forEach((l, i) => taken.push(at({ formality: 0, attitude: levelCentre(i) }, width(tr(l)), 15, 7 + width(tr(l)) / 2, i === 2 ? -10 : 0)));
  for (const n of all) if (n.number) taken.push(at(n.tone, 18, 18));
  const free = (b: Box) => b[0] >= 0 && b[0] + b[2] <= W && taken.every((t) => b[0] >= t[0] + t[2] || t[0] >= b[0] + b[2] || b[1] >= t[1] + t[3] || t[1] >= b[1] + b[3]);
  const dist = (n: Neighbour) => Math.hypot(n.tone.formality - here.formality, n.tone.attitude - here.attitude);
  const shown: [Neighbour, Label][] = [];
  for (const n of [...all].sort((a, b) => dist(a) - dist(b))) {
    const w = width(n.text);
    const spots: [Label, Box][] = n.number
      ? [
          ["above", at(n.tone, w, 15, 0, -17)],
          ["right", at(n.tone, w, 15, 11 + w / 2, 0)],
          ["left", at(n.tone, w, 15, -11 - w / 2, 0)],
          ["below", at(n.tone, w, 15, 0, 17)],
        ]
      : [["above", at(n.tone, w, 20, 0, -9)]];
    const spot = spots.find(([, box]) => free(box));
    if (spot) taken.push(spot[1]);
    if (n.number) shown.push([n, spot?.[0] ?? "none"]);
    else if (n.pinned) shown.push([n, "above"]);
    else if (spot && n.text.length <= 18 && shown.length < 6) shown.push([n, "above"]);
  }
  return shown;
}

export function createToneMap(options: ToneMapOptions): HTMLElement {
  let tone = { ...options.tone };
  const map = node("div", "tone-map");
  map.append(node("div", "tone-axis tone-axis-x"), node("div", "tone-axis tone-axis-y"));
  const formality = FORMALITY.map((label, i) => {
    const l = node("span", `tone-label tone-label-x${isLow(i) ? " tone-label-low" : ""}`, tr(label));
    place(l, { formality: levelCentre(i) });
    return l;
  });
  const attitude = ATTITUDE.map((label, i) => {
    const l = node("span", `tone-label tone-label-y${i === 2 ? " tone-label-mid" : ""}`, tr(label));
    place(l, { attitude: levelCentre(i) });
    return l;
  });
  map.append(...formality, ...attitude);
  for (const [n, label] of layOut(tone, options.neighbours ?? [])) {
    const word = node("span", n.number ? "tone-similar" : "tone-neighbour", n.number ? String(n.number) : n.text);
    word.setAttribute("aria-hidden", "true");
    if (n.number) {
      word.style.background = toneColour(n.tone);
      if (label !== "none") word.append(node("span", `tone-similar-text tone-similar-${label}`, n.text));
    }
    place(word, n.tone);
    map.append(word);
  }

  // One scale known: a line across the other one, rather than pretending to know both.
  const line = node("div", "tone-line");
  const dot = node("button", "tone-dot") as HTMLButtonElement;
  dot.type = "button";
  map.append(line, dot);

  const draw = () => {
    const f = tone.formality !== undefined;
    const a = tone.attitude !== undefined;
    line.hidden = f === a;
    line.className = `tone-line ${f ? "tone-line-v" : "tone-line-h"}`;
    line.style.cssText = "";
    place(line, tone);
    line.style.background = toneColour(tone);
    dot.classList.toggle("tone-dot-unset", !(f && a));
    dot.style.background = f && a ? toneColour(tone) : "";
    place(dot, { formality: tone.formality ?? 0, attitude: tone.attitude ?? 0 });
    formality.forEach((l, i) => l.classList.toggle("on", f && levelOf(tone.formality!) === i));
    attitude.forEach((l, i) => l.classList.toggle("on", a && levelOf(tone.attitude!) === i));
    const text = toneText(tone) || tr("not placed yet");
    dot.setAttribute("aria-label", tr("{word}: {place}. Arrow keys move it.", { word: options.headword, place: text }));
    dot.title = isPlaced(tone) ? `${text} ${tr("(drag to move)")}` : tr("Drag, or click the map, to place this word");
  };
  draw();

  const at = (e: MouseEvent): Tone => {
    const r = map.getBoundingClientRect();
    return { formality: fromFraction((e.clientX - r.left) / r.width), attitude: -fromFraction((e.clientY - r.top) / r.height) };
  };
  const save = () => options.onChange({ formality: tone.formality ?? 0, attitude: tone.attitude ?? 0 });

  // Only the dot can be dragged, so that a finger on the map still scrolls the page.
  let moved = false;
  dot.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dot.setPointerCapture(e.pointerId);
    dragging = true;
    moved = false;
  });
  dot.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    moved = true;
    tone = at(e);
    draw();
  });
  const stop = () => {
    if (!dragging) return;
    dragging = false;
    if (moved) save();
  };
  dot.addEventListener("pointerup", stop);
  dot.addEventListener("pointercancel", stop);
  dot.addEventListener("lostpointercapture", stop);
  map.addEventListener("click", (e) => {
    if ((e.target as Node) === dot) return; // a drag, or a press on the dot itself
    tone = at(e);
    draw();
    save();
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  dot.addEventListener("keydown", (e) => {
    const move = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] }[e.key];
    if (!move) return;
    e.preventDefault();
    e.stopPropagation();
    tone = { formality: clampTone((tone.formality ?? 0) + move[0]), attitude: clampTone((tone.attitude ?? 0) + move[1]) };
    draw();
    clearTimeout(timer);
    timer = setTimeout(save, 600);
  });
  return map;
}

const PLACES = [
  ["🚫", msg("Better not")],
  ["🍻", msg("With friends")],
  ["👥", msg("With anyone")],
  ["💼", msg("At work")],
  ["⚖️", msg("In court")],
];
const FACES = ["😠", "🙁", "😐", "🙂", "🤩"];

/** "Where would you say it?": the word in a speech bubble above the place it fits. */
export function createToneScene(headword: string, tone: Partial<Tone>): HTMLElement | undefined {
  if (tone.formality === undefined) return undefined;
  const mood = tone.attitude === undefined ? undefined : levelOf(tone.attitude);
  // An offensive word is best avoided anywhere, however informal it is.
  const spot = mood === 0 ? 0 : levelOf(tone.formality);
  const scene = node("div", "tone-scene");
  scene.setAttribute("role", "img");
  scene.setAttribute("aria-label", `${tr("Where would you say it?")} ${tr(PLACES[spot][1])}. ${toneText(tone)}.`);
  const row = node("div", "tone-bubble-row");
  const bubble = node("span", "tone-bubble", `${mood === undefined ? "" : `${FACES[mood]} `}${headword}`);
  bubble.style.left = `${spot * 25}%`;
  bubble.style.transform = `translateX(-${spot * 25}%)`;
  bubble.style.borderColor = toneColour(tone);
  const tail = node("span", "tone-tail");
  tail.style.left = `${spot * 20 + 10}%`;
  tail.style.background = toneColour(tone);
  row.append(bubble, tail);
  const places = node("div", "tone-places");
  PLACES.forEach(([icon, label], i) => {
    const p = node("span", i === spot ? "on" : "");
    p.append(node("i", "", icon), tr(label));
    places.append(p);
  });
  scene.append(row, places);
  return scene;
}
