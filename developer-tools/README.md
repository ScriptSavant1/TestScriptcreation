# Developer tools

JWT decoder, JSON formatter, XML formatter, URL encoder and Base64, as five pages of the portal. Everything is worked out in the browser: what is pasted is never saved and never sent.

## Switch them off or on

Edit `config/dev-tools.json` on the server:

```json
{ "enabled": false }
```

The next page load has no menu group, no Home strip, no Help section and no quick search entries, and the page's address answers "Not found". `true` brings them back. No restart is needed. A file that cannot be read leaves the tools on and writes a warning to the server log. A server without this folder simply has no Developer tools.

Copying a new release over the server replaces this file: check it afterwards if the tools should stay off.

## Files

| Path | What it holds |
|---|---|
| `config/dev-tools.json` | The switch |
| `server.js` | Reads the switch; serves the page (`/dev-tools`) and its files (`/dt`) |
| `engine/dev-tools.js` | The work: JSON, XML, JWT, URL and Base64 functions (no page code) |
| `web/` | The page: `index.html`, `page.js`, `dev-tools.css` |
| `tests/` | Unit tests (`npx jest developer-tools`) |

The extractor and request-body code, and the reading of a JSON path, are Script Studio's own (`studio-codegen.js`, `shared/vugen-codegen.js`, `portal/studio-editor.js`), loaded from the portal, so they cannot differ from what a script gets.

Outside this folder the portal has: the menu group (`partials/shell.ejs`, `portal/shell.js`, `shell.css`), the Home strip (`partials/home.ejs`), the Help section (`partials/help.ejs`) and the panel (`index.ejs`), each drawn only while the tools are on.
