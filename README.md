<p align="center">
  <img src="public/icons/icon-1024.png" alt="Inkflow logo" width="96" height="96" />
</p>

<h1 align="center">Inkflow</h1>

<p align="center">
  A local-first, hand-drawn whiteboard that lives in your browser.
</p>

<p align="center">
  <a href="https://inflowstudio.inkflowstudio.workers.dev"><img alt="Live demo" src="https://img.shields.io/badge/live_demo-inflowstudio.inkflowstudio.workers.dev-bc5509?style=flat-square" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-bc5509?style=flat-square" /></a>
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers-f38020?style=flat-square&logo=cloudflare&logoColor=white" />
  <img alt="Bun" src="https://img.shields.io/badge/Bun-runtime-f9f1e1?style=flat-square&logo=bun&logoColor=black" />
</p>

<p align="center">
  <a href="https://inflowstudio.inkflowstudio.workers.dev"><strong>Open the app</strong></a>
  ·
  <a href="docs/collab-lld.md"><strong>Live session design</strong></a>
  ·
  <a href="https://github.com/Akashdeep-Patra/inkflow/issues"><strong>Report a bug</strong></a>
</p>

<img src="docs/screenshots/editor.png" alt="Inkflow editor with a hand-drawn rectangle, arrow and decision diamond" width="100%" />

---

## Why Inkflow

- **Local first.** Your scenes live in your browser's storage. No account, no sign-up, no cloud copy of your drawings.
- **Hand-drawn feel.** Sketchy shapes, hachure fills, arrows that bind to shapes, and freehand strokes.
- **Live sessions.** Share a link and a guest opens the same scene in a second browser. Edits travel browser to browser over a direct WebRTC connection. The link is the whole permission. The guest keeps nothing after the session ends.
- **Your files, your way.** Export a scene, take a ZIP backup of everything, or restore it on another machine.
- **Self-hostable.** One Worker, one session object, no database. Deploy it to your own Cloudflare account.

## Features

### Canvas
- Shapes: rectangle, diamond, ellipse, line, arrow, freehand, text, frame, image
- Selection, multi-select, resize, rotate, duplicate, lock, layers
- Bind arrows to shapes, edit text in place, snap to grid
- Hand-drawn stroke styles: roughness, hachure and cross-hatch fills, stroke width and style, arrowheads, opacity
- Zoom, pan, minimap, zen mode, dark and light themes
- Undo and redo, copy and paste, keyboard shortcuts

### Workspace
- Dashboard with live thumbnails, search, favorites and relative times
- Collections to group scenes
- Starter shape library
- Backup and restore as a ZIP file

### Live sessions
- Start a session from the Share dialog and send an invite link
- View-only or can-edit links
- Guest cursors and presence
- The host is the only writer; guests drop ops from any other id
- The host can reload, lose its network or sleep its laptop. The session waits for it until the time limit
- End the session early, or let the clock end it

### Export
- PNG (1× and 2×), JPEG, WebP and SVG
- Editable `.excalidraw` JSON
- PDF slides from frames

### Live session flow

```mermaid
sequenceDiagram
    participant H as Host browser
    participant G as Guest browser
    participant W as Cloudflare Worker
    participant S as Session object

    H->>W: POST /api/sessions
    W->>S: create room (link hash, host key, snapshot)
    H-->>G: invite link
    G->>W: POST /api/sessions/:token/join
    W->>S: claim seat, get room ticket
    S-->>G: welcome + snapshot
    H<<-->>G: edits over direct WebRTC
    Note over G,S: relay path when a direct path fails
    H->>W: POST /api/sessions/:token/end
    S-->>G: session-end
```

The full design is in [`docs/collab-lld.md`](docs/collab-lld.md).

## Quick start

You need [Bun](https://bun.sh) and Node 20.19 or newer (Node 22 LTS works).

```sh
git clone https://github.com/Akashdeep-Patra/inkflow.git
cd inkflow
bun install
bun run dev
```

Open the URL that Vite prints. Live sessions work in local development too.

| Script | What it does |
| --- | --- |
| `bun run dev` | Start the local dev server on `127.0.0.1` |
| `bun run build` | Build the browser app and the Worker |
| `bun run typecheck` | Type-check browser and Worker code |
| `bun test` | Run the unit tests |
| `bun run test:e2e` | Run the backup and restore tests |
| `bun run deploy:cf` | Deploy the Worker to Cloudflare |

## Deploy your own

Inkflow runs on Cloudflare Workers. The browser app is served as static assets. Live sessions use one Durable Object class, `CollabSession`. There is no database and nothing to migrate.

```sh
bunx wrangler login
bun run build
bun run deploy:cf
```

`wrangler.jsonc` holds the Worker name, the Durable Object binding and the migration. Change `"name"` to your own Worker name before the first deploy.

## Architecture

```
Browser (React 19, Vite, Zustand, IndexedDB)
  │
  ├─ static assets ─────────────► Worker (Hono)
  │                                 ├─ /api/health, /api/session
  │                                 └─ /api/sessions/* ──► CollabSession (Durable Object)
  │                                                          link hash · invites · seats · snapshot · clock
  │
  └─ WebRTC data channel ◄────── direct between browsers
       (Worker socket is the signaling path and the fallback relay)
```

- The scene lives in the browser. The server never stores a saved scene.
- During a live session the Worker keeps one small record per room (about 2 KB): the hashed link, the host public key, claimed invites, guest names, the last snapshot and the end time. It deletes it when the session ends.
- The host signs its ops with its key. Clients accept ops from the host id only.

## Project layout

```
src/
  client/
    components/     editor, dashboard, dialogs
    collab/         session state machine, socket, crypto keys, transport
    storage/        IndexedDB storage and backup
    lib/            geometry, SVG renderer, export helpers
    store/          Zustand stores
    styles/         theme tokens
  worker/
    app.ts          Hono app: health, session, live-session routes
    auth.ts         session helper and environment bindings
    collab/         routes, Durable Object, protocol
  shared/           types shared by browser and Worker
docs/               design notes and plans
scripts/            post-build and e2e scripts
tests/              unit tests
public/             icons and manifest
```

## Docs

- [`docs/collab-lld.md`](docs/collab-lld.md) — live-session low-level design
- [`docs/plan.md`](docs/plan.md) — feature spec and status
- [`docs/editor-actions.md`](docs/editor-actions.md) — editor actions and shortcuts
- [`docs/backup.md`](docs/backup.md) — backup and restore format
- [`docs/editor-config-audit.md`](docs/editor-config-audit.md) — editor config audit

## Known limits

- Live sessions have no host handover. If the host never comes back, the session waits until its time limit.
- One host writer per session. A second host tab is refused.
- A relay fallback is used when a direct connection fails. A TURN server is not set up.
- Closed-tab resume: the host seat is kept per tab. Closing the tab or quitting the browser loses it.
- No account sync between devices yet. Use backup and restore to move scenes.

## Contributing

1. Fork the repo and make a branch.
2. Run `bun run typecheck`, `bun test` and `bun run build` before you open a pull request.
3. Keep the theme tokens and existing UI primitives. Do not add a new color outside `src/client/styles/globals.css`.
4. Write short sentences in code comments and commit messages. Explain why, not what.

Ideas and bug reports are welcome in [Issues](https://github.com/Akashdeep-Patra/inkflow/issues).

## License

[MIT](LICENSE) © 2026 Akashdeep Patra. The Inkflow name and logo belong to the project.
