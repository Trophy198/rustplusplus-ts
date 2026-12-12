/*
    Copyright (C) 2026 Alexander Emanuelsson (alexemanuelol)

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.

    https://github.com/alexemanuelol/rustplusplus

*/

/*
    guildId is a checked Discord id or empty; error is one of the fixed messages in webServer.ts. With a
    noCodeText there is nothing to log in with yet, so it replaces the form.
*/
export function loginPage(guildId: string, error: string, noCodeText: string): string {
    const form = noCodeText ? `
        <p>${escapeHtml(noCodeText)}</p>` : guildId ? `
        <form method="post" action="/login">
            <input type="hidden" name="g" value="${guildId}" />
            <input type="password" name="password" placeholder="Code" aria-label="Code" autofocus required
                maxlength="128" />
            <button type="submit">Log in</button>
        </form>
        <p class="hint">The code is set in your Discord server with <code>/web password</code>.</p>` : `
        <p class="hint">Run <code>/web link</code> in your Discord server and open the link it gives you.</p>`;

    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>rustplusplus · Log in</title>
<style>
    :root { color-scheme: dark; }
    body { margin: 0; background: #12100e; color: #e6e1d8; font: 14px/1.5 -apple-system, Segoe UI, Roboto, sans-serif;
        min-height: 100vh; display: flex; align-items: center; justify-content: center; }
    main { width: 300px; background: #1b1815; border: 1px solid #2c2823; border-radius: 10px; padding: 22px; }
    h1 { font-size: 16px; margin: 0 0 14px; } h1 b { color: #cd412b; }
    input[type=password], button { width: 100%; box-sizing: border-box; background: #26221d; color: #e6e1d8;
        border: 1px solid #3a352e; border-radius: 6px; padding: 9px 10px; font: inherit; margin-bottom: 10px; }
    button { background: #cd412b; border-color: #cd412b; color: #fff; cursor: pointer; }
    .hint { font-size: 12px; color: #8a8377; margin: 4px 0 0; }
    .error { color: #ff7a66; font-size: 13px; margin: 0 0 10px; }
    code { background: #26221d; padding: 1px 5px; border-radius: 4px; }
</style></head>
<body><main>
    <h1><b>rustplusplus</b> · Team Timeline</h1>
    ${error ? `<p class="error">${error}</p>` : ''}${form}
</main></body></html>`;
}

function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);
}
