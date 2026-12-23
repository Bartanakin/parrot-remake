import { tr } from "../shared/i18n.ts";

/** The Anthropic API key lives only in this browser's local storage, never in Google Drive. */
const KEY = "parrot.anthropicKey";

/**
 * Pasting often brings hidden extras: a line break where the key wrapped, a zero-width
 * space, or a phone keyboard turning "-" into "–". Keys are plain letters, digits, "-" and "_".
 */
export function cleanApiKey(raw: string): string {
  return raw
    .replace(/[\u2010-\u2015\u2212]/g, "-") // dashes a keyboard may have "corrected"
    .replace(/[\s\u00AD\u200B-\u200D\u2060\uFEFF]/g, ""); // spaces, line breaks, invisible characters
}

/** Why a (cleaned) key can't be right, or undefined if it looks fine. */
export function keyProblem(key: string): string | undefined {
  if (!key) return undefined;
  const odd = [...new Set(key.replace(/[A-Za-z0-9_-]/g, ""))];
  if (odd.length) return tr("The key contains characters a key never has ({odd}). Copy it again from the Claude Console.", { odd: odd.map((c) => `“${c}”`).join(" ") });
  if (!key.startsWith("sk-ant-")) return tr("Claude keys start with “sk-ant-”. Check you copied the whole key.");
  return undefined;
}

export const getApiKey = () => cleanApiKey(localStorage.getItem(KEY) ?? "");

/** Saves the cleaned key; returns a problem to show instead of saving, if there is one. */
export function setApiKey(raw: string): string | undefined {
  const key = cleanApiKey(raw);
  const problem = keyProblem(key);
  if (problem) return problem;
  if (key) localStorage.setItem(KEY, key);
  else localStorage.removeItem(KEY);
  return undefined;
}
