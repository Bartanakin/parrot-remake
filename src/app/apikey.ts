/** The Anthropic API key lives only in this browser's local storage, never in Google Drive. */
const KEY = "parrot.anthropicKey";
export const getApiKey = () => localStorage.getItem(KEY) ?? "";
export const setApiKey = (k: string) => (k.trim() ? localStorage.setItem(KEY, k.trim()) : localStorage.removeItem(KEY));
