# Getman

A desktop API client in the style of Postman, built with Electron and React. It runs on Windows, macOS and Linux.

## Requirements
- Node.js 18 or newer (20 LTS recommended): https://nodejs.org

## Run in development
```bash
npm install
npm run dev        # starts Vite and opens the Getman window with hot reload
```

## Ready-made Windows build
- `release/Getman-Portable-1.0.0.exe`: one file. Double-click to run; nothing is installed.
- `release/Getman-1.0.0-win.zip`: unzip anywhere and run `Getman.exe`. It starts faster than the portable exe.

Neither build is code-signed, so Windows SmartScreen may warn you the first time. Click **More info → Run anyway**.

## Build installers
```bash
npm run dist:win            # Windows: setup installer + portable .exe -> release/  (run on Windows)
npm run dist:win:portable   # portable .exe + zip only (also works from Linux/macOS without Wine)
npm run dist:mac     # macOS .dmg (must be built on a Mac)
npm run dist:linux   # AppImage + .deb
```

## Engine tests
```bash
npm test             # HTTP engine, cookies, scripts (pm.*), WebSocket
```

## Features
**Requests**
- Methods: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS
- Query params kept in sync with the URL, plus path variables (`/users/:id`)
- Headers. Auto headers are added unless you set them yourself.
- Body types: none, form-data (text and file), x-www-form-urlencoded, raw (JSON/Text/JS/HTML/XML), binary file, GraphQL
- Auth: Bearer, Basic, API Key (in a header or the query), OAuth 2.0 access token, and inherit-from-parent
- Per-request settings: timeout, SSL verification, follow redirects
- Paste a cURL command into the URL bar and it is converted automatically

**Responses**
- Pretty, Raw and Preview views, with HTML preview and image display
- Headers, cookies, test results and a script console
- Status, time (TTFB and download) and size
- Copy the response or save it to a file

**Organisation**
- Collections, nested folders and drag-and-drop reordering
- Tabs with unsaved-change markers, and drafts that survive restarts
- Request history grouped by day

**Variables**
- `{{var}}` everywhere. Defined variables are highlighted green, undefined ones red.
- Scopes, from highest to lowest priority: local, data, environment, collection, global
- Dynamic variables: `{{$guid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, `{{$randomEmail}}`, and more

**Scripts** (Postman-compatible `pm` API)
- Pre-request and test scripts at collection, folder and request level
- `pm.test`, `pm.expect` (Chai), `pm.response.to.have.status(...)`, `pm.environment/globals/collectionVariables/variables`
- `pm.request.headers.add/upsert/remove`, `pm.sendRequest` (callback or `await`), `pm.execution.setNextRequest/skipRequest`
- Legacy `tests[...]` and `postman.setEnvironmentVariable`
- `require('crypto')` and `require('chai')`
- Scripts run in a Node `vm` with a 5-second limit for synchronous code. This is not a hard security sandbox, so only run scripts you trust.

**Collection Runner**
- Run a whole collection or one folder
- Iterations, delay, a CSV or JSON data file, stop on failure, and keep or discard variable changes
- Export results as JSON

**Other**
- WebSocket client: connect, send, message log and search
- Code generation: cURL, PowerShell, JS fetch, Node axios, Python requests, C# HttpClient, Go, PHP
- Import Postman collections (v2.0/v2.1), environments, globals, cURL and Getman backups. Export collections and environments in Postman format.
- Cookie jar and manager, proxy setting, dark and light themes

## Keyboard shortcuts
| Action | Shortcut |
|---|---|
| Send | Ctrl+Enter |
| Save | Ctrl+S |
| New tab | Ctrl+T |
| Close tab | Ctrl+W |
| Next / previous tab | Ctrl+Tab / Ctrl+Shift+Tab |
| Import | Ctrl+O |

## Project layout
```
electron/   main process: http.cjs (undici engine), scripts.cjs (pm sandbox), ws.cjs, store.cjs, main.cjs, preload.cjs
src/        React UI: components/, lib/ (model, vars, execute, curl, codegen, postman, csv), store.js
tests/      engine tests
```

Data is saved to `getman-data.json` in the OS app-data folder. Its exact path is shown under Settings, then Data.
