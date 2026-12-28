import { tr } from "../shared/i18n.ts";

/** The page that says how an AI assistant can show you around, and how Claude can work with your words. */
const GUIDE = "https://raw.githubusercontent.com/Bartanakin/parrot-remake/master/plugin/skills/parrot-tour/SKILL.md";
const PLUGIN = "Bartanakin/parrot-remake";

const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
/** A text to take elsewhere, with a button that copies it. */
const copyBox = (text: string) => `<div class="copy"><span>${text}</span><button class="secondary" data-act="copy">${tr("Copy")}</button></div>`;

export const agentsButton = () => `<button class="secondary agents" data-act="agents">🤖 ${tr("Connect AI agents to walk you through the app and much more…")}</button>`;

export function agentsPage(): string {
  const server = new URL("/mcp", location.href).href;
  return `
    <div class="panel">
      <h3>${tr("Get a guided tour")}</h3>
      <p>${tr("Send this message to Claude, or to another AI assistant that can open links. It will guide you one step at a time.")}</p>
      ${copyBox(tr("Show me around Parrot, an app for learning English words. Open this guide and lead me through it one step at a time. Speak English to me. My app is in English too: {guide}", { guide: GUIDE }))}
    </div>
    <div class="panel">
      <h3>${tr("Let Claude work with your words")}</h3>
      <p>${tr("Claude can suggest translations, tone and similar words, and collect words from what you read or watch. It saves only what you agree to.")}</p>
      <ol>
        <li>${tr("Open {link} and add a custom connector with this address:", { link: link("https://claude.ai/customize/connectors", tr("Claude's connectors")) })} ${copyBox(server)}</li>
        <li>${tr("Press Connect and sign in with the Google account you use in Parrot.")}</li>
        <li>${tr("In Claude, open Customize → Plugins → Add → Add marketplace → Add from a repository and enter this name:")} ${copyBox(PLUGIN)}</li>
        <li>${tr("Back on the Plugins page, add “parrot” under “From your marketplaces”. A green tick appears on it.")}</li>
      </ol>
      <p class="muted">${tr("Your words then pass through Parrot's server on their way to Claude. The server doesn't keep them.")}</p>
    </div>`;
}

/** Copies the text beside the button. Where the browser doesn't allow it, the text is selected instead. */
export async function copyBeside(button: HTMLElement) {
  const text = button.previousElementSibling as HTMLElement;
  try {
    await navigator.clipboard.writeText(text.textContent ?? "");
    button.textContent = tr("Copied");
  } catch {
    getSelection()?.selectAllChildren(text);
  }
}
