import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";

/** The two pages people see while they connect Claude. English, or Polish when the browser asks for it. */
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const TEXTS = {
  en: {
    title: (app: string) => `Let ${app} use your Parrot words?`,
    from: (domain: string) => `This app is published by <strong>${domain}</strong>.`,
    host: (host: string) => `Access will be sent to <strong>${host}</strong>.`,
    local: "This sends access to a program on your computer. Go on only if you have just started connecting Parrot from it.",
    can: "It will be able to read your words, add new ones, fill in empty fields and correct words on the scratch list. It can't delete your saved words or open your other files.",
    server: "Your words pass through this Parrot server on their way between Google Drive and Claude. The server doesn't keep them. It keeps your Google sign-in, encrypted.",
    next: "Next, Google asks you to sign in. Use the same Google account as in Parrot.",
    allow: "Go on to Google",
    deny: "Cancel",
    problem: "That didn't work",
    again: "Go back to Claude and connect Parrot again.",
  },
  pl: {
    title: (app: string) => `Czy ${app} może korzystać z Twoich słów w Parrocie?`,
    from: (domain: string) => `Tę aplikację wydaje <strong>${domain}</strong>.`,
    host: (host: string) => `Dostęp trafi do: <strong>${host}</strong>.`,
    local: "Dostęp trafi do programu na Twoim komputerze. Kontynuuj tylko wtedy, gdy właśnie łączysz w nim Parrota.",
    can: "Będzie mogła czytać Twoje słowa, dodawać nowe, uzupełniać puste pola i poprawiać słowa w brudnopisie. Nie może usuwać zapisanych słów ani otwierać Twoich innych plików.",
    server: "Twoje słowa przechodzą przez ten serwer Parrota w drodze między Dyskiem Google a Claude'em. Serwer ich nie przechowuje. Przechowuje zaszyfrowane logowanie do Google.",
    next: "Teraz Google poprosi o zalogowanie. Wybierz to samo konto Google co w Parrocie.",
    allow: "Przejdź do Google",
    deny: "Anuluj",
    problem: "Nie udało się",
    again: "Wróć do Claude'a i połącz Parrota jeszcze raz.",
  },
};

const language = (request: Request) => (/^\s*pl\b/i.test(request.headers.get("Accept-Language") ?? "") ? "pl" : "en");

function page(lang: "en" | "pl", title: string, body: string): string {
  return `<!doctype html>
<html lang="${lang}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Parrot</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 34rem; margin: 0 auto; padding: 2rem 1rem; }
  h1 { font-size: 1.4rem; line-height: 1.3; }
  .warn { border-left: 4px solid #d08a1d; padding-left: .8rem; }
  button { font: inherit; padding: .6rem 1.1rem; border-radius: .5rem; border: 1px solid #2f7d4f; background: none; color: inherit; cursor: pointer; }
  button.main { background: #2f7d4f; color: #fff; font-weight: 600; }
</style>
<p>🦜 Parrot</p>
<h1>${title}</h1>
${body}
</html>`;
}

/** Everything that came from the app that asks is escaped: a stranger may have written it. */
export function consentPage(request: Request, details: ConsentDescription, handle: string): string {
  const lang = language(request);
  const t = TEXTS[lang];
  return page(
    lang,
    t.title(escape(details.clientName)),
    `<p>${t.from(escape(details.clientDomain ?? "?"))} ${t.host(escape(details.redirectHost))}</p>
${details.redirectIsLoopback ? `<p class="warn">${t.local}</p>` : ""}
<p>${t.can}</p>
<p>${t.server}</p>
<p>${t.next}</p>
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <button class="main" name="decision" value="approve">${t.allow}</button>
  <button name="decision" value="deny">${t.deny}</button>
</form>`,
  );
}

export function problemPage(request: Request, message: string, status = 400): Response {
  const lang = language(request);
  const t = TEXTS[lang];
  return new Response(page(lang, t.problem, `<p lang="en">${escape(message)}</p>\n<p>${t.again}</p>`), {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" },
  });
}
