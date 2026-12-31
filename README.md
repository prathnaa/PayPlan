# PayPlan (decivio): Subscription Decision Engine

React + Vite dashboard, Express + SQLite backend, Gmail invoice reading, an Android usage app and browser extensions.

## Run it on your computer

Needs Node.js 22 LTS (or 20.19+). Open this folder in VS Code, then open a terminal.

```bash
npm install
```

```bash
npm run setup
```

```bash
npm run server
```

Open a second terminal:

```bash
npm run dev
```

Then open http://localhost:5173 and register an account.

## Gmail Import (optional)

In `server/.env`, add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. In Google Cloud Console, add
`http://localhost:5001/api/gmail/callback` as an authorised redirect URI, enable the Gmail API and add
your address as a test user. Restart `npm run server`.

## Folders

| Folder | Contents |
|---|---|
| `src/` | Dashboard screens and decision rules |
| `server/` | Express backend, SQLite database, Gmail reading |
| `web/` | Public website version (no server) |
| `claude-web/` | Claude-hosted version |
| `android-usage/` | Android usage app (Java) |
| `browser-extension/`, `safari-extension/` | Usage trackers (Manifest V3) |
| `gmail-parser/`, `tests/` | Tests (`npm test`) |

To load the Chrome or Edge extension: open the extensions page, turn on Developer mode, choose
**Load unpacked** and select `browser-extension/`.
