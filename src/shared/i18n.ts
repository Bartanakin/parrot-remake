/**
 * Texts are written in English in the code and looked up here. Without a dictionary (the Firefox
 * extension, tests) they stay English. "{name}" is filled in, and "{n|word|words}" picks the form
 * for the number n: two forms in English, three in Polish (1 słowo, 2 słowa, 5 słów).
 */
export type Language = "en" | "pl";

let current: Language = "en";
let texts: Record<string, string> = {};

export const language = () => current;
export function setLanguage(lang: Language, dictionary: Record<string, string> = {}) {
  current = lang;
  texts = dictionary;
}

function form(n: number, forms: string[], polish: boolean): string {
  if (!polish) return forms[n === 1 ? 0 : 1];
  const few = n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14);
  return forms[n === 1 ? 0 : few ? 1 : 2];
}

/** Translates a text. Values are put in as they are, so escape them first when the result is HTML. */
export function tr(text: string, values: Record<string, string | number> = {}): string {
  const found = Object.hasOwn(texts, text) ? texts[text] : undefined;
  return (found ?? text).replace(/\{(\w+)((?:\|[^|}]*)*)\}/g, (whole, name: string, forms: string) => {
    if (!(name in values)) return whole;
    return forms ? form(Number(values[name]), forms.slice(1).split("|"), found !== undefined && current === "pl") : String(values[name]);
  });
}

/** Marks a text that is translated later, where it is shown. */
export const msg = (text: string) => text;
