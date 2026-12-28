<div align="center">

<img src="docs/brand/banner.png" width="100%" alt="Inkflow — think with a pen" />

**A local-first, hand-drawn whiteboard that lives in your browser.**

Sketch ideas, plan with your team and share a live link. Your drawings stay on your device.

<br/>

<a href="https://inkflowstudion.inkflowstudio.workers.dev"><img alt="Try Inkflow live" src="https://img.shields.io/badge/TRY_IT_LIVE-inkflowstudion.inkflowstudio.workers.dev-bc5509?style=for-the-badge&labelColor=1a1a1a" /></a>
<a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/LICENSE-MIT-bc5509?style=for-the-badge&labelColor=1a1a1a" /></a>
<a href="https://github.com/Akashdeep-Patra/inkflow/issues"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-WELCOME-bc5509?style=for-the-badge&labelColor=1a1a1a" /></a>

<br/>

<img alt="React 19" src="https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white" />
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&logo=typescript&logoColor=white" />
<img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers-f38020?style=flat-square&logo=cloudflare&logoColor=white" />
<img alt="Bun" src="https://img.shields.io/badge/Bun-runtime-f9f1e1?style=flat-square&logo=bun&logoColor=black" />

</div>

<img src="docs/screenshots/editor.png" alt="The Inkflow editor: a hand-drawn rectangle, arrow and decision diamond on a white canvas" width="100%" />

---

## Why Inkflow

| ✏️ Draw like on paper | ⚡ Go live in one click | 🔒 Your data stays yours | 📦 Take it anywhere |
| :--- | :--- | :--- | :--- |
| Sketchy shapes, hachure fills and freehand strokes. Arrowheads that stick to shapes. Text, frames and images. | Send a link. A guest opens the same scene in a second browser and you draw together. No account needed. | No sign-up and no cloud copy. Every scene lives in your browser's storage. There is no database. | Export PNG, SVG or editable JSON. Make a ZIP backup and restore it on another machine. |

---

## Look what it can do

**🎨 The canvas**
- Rectangles, diamonds, ellipses, lines, arrows, freehand, text and frames
- Hand-drawn strokes with hachure and cross-hatch fills
- Move, resize, rotate, lock, duplicate, group your way through ideas
- Snap to grid, zoom, minimap, zen mode and dark theme

**🔴 Live sessions**

<img src="docs/screenshots/live-session.png" alt="The Share dialog during a live session" width="100%" />

- Start from **Share**, pick view-only or can-edit, send the link
- Guests see your drawing at once and draw back
- Edits fly browser to browser over a direct WebRTC link
- Close your lid or lose Wi-Fi: the room waits for you until the time limit

**📤 Exports**
- PNG, JPEG, WebP and SVG
- Editable `.excalidraw` JSON
- PDF slides from frames

**🗂 Your workspace**

<img src="docs/screenshots/dashboard.png" alt="The Inkflow dashboard with two scenes" width="100%" />

- Dashboard with live thumbnails, search and favorites
- Collections to keep scenes tidy
- Starter shape library
- One-click ZIP backup and restore

---

## Try it in 30 seconds

### Use it now
👉 **[inkflowstudion.inkflowstudio.workers.dev](https://inkflowstudion.inkflowstudio.workers.dev)**

No account. No install. Your scenes stay in that browser.

### Run it yourself

You need [Bun](https://bun.sh) and Node 20.19 or newer.

```sh
git clone https://github.com/Akashdeep-Patra/inkflow.git
cd inkflow
bun install
bun run dev
```

Open the URL that Vite prints. Live sessions work in local development too.

### Put it on your own Cloudflare account

```sh
bunx wrangler login
bun run build
bun run deploy:cf
```

One Worker, one small session object, **no database**. Change `"name"` in `wrangler.jsonc` first and it is yours.

---

## Good to know

- **No account.** Inkflow is local-first. It opens in any modern browser and keeps your work on the device.
- **No database.** Scenes live in IndexedDB. A live session keeps one tiny (~2 KB) record in a Cloudflare object and deletes it when the session ends.
- **No tracking.** No analytics, no ads.
- **Open source.** MIT license. Fork it, remix it, ship it.

---

## Under the hood

<details>
<summary><b>Tech stack, architecture and project layout</b> (click to open)</summary>

<br/>

**Stack:** React 19 · TypeScript · Vite · Zustand · Tailwind CSS · Hono · Cloudflare Workers + Durable Objects · WebRTC

**How a live session works**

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

- The scene lives in the browser. The server never stores a saved scene.
- The host signs its ops with its key. Clients accept ops from the host id only.
- The Worker socket is the signaling path, and the fallback relay when a direct connection fails.
- Full design: [`docs/collab-lld.md`](docs/collab-lld.md)

**Project layout**

```
src/
  client/
    components/     editor, dashboard, dialogs
    collab/         session state machine, socket, crypto keys, transport
    storage/        IndexedDB storage and backup
    lib/            geometry, SVG renderer, export helpers
    store/          Zustand stores
    styles/         theme tokens
  routes/           TanStack Start file routes
  server/           Bun local server, CLI and MCP adapters
  worker/
    app.ts          Hono app: health, session, live-session routes
    auth.ts         session helper and environment bindings
    collab/         routes, Durable Object, protocol
  shared/           types shared by browser and Worker
docs/               design notes
e2e/                Playwright end-to-end tests
scripts/            post-build and daemon installer scripts
tests/              unit tests
public/             icons and manifest
```

**Scripts**

| Script | What it does |
| --- | --- |
| `bun run dev` | Start the local dev server on `127.0.0.1` |
| `bun run build` | Build the browser app and the Worker |
| `bun run typecheck` | Type-check browser and Worker code |
| `bun run test` | Run the unit and load tests (Vitest) |
| `bun run test:unit` | Run only the unit tests |
| `bun run test:load` | Run only the load test |
| `bun run test:e2e` | Run the browser end-to-end tests (Playwright) |
| `bun run test:coverage` | Run the unit and load tests with coverage |
| `bun run deploy:cf` | Deploy the Worker to Cloudflare |

## Run the local package

Build the web app, then run the Node package:

```bash
bun run build
bun run start
```

The package serves the built web app at `http://127.0.0.1:47821/` and exposes MCP at `http://127.0.0.1:47821/mcp`.

**More docs**

- [`docs/collab-lld.md`](docs/collab-lld.md) — live-session low-level design
- [`docs/editor-actions.md`](docs/editor-actions.md) — editor actions and shortcuts
- [`docs/backup.md`](docs/backup.md) — backup and restore format

</details>

---

## Known limits

- A guest can take over the host seat after the host is away for 10 seconds. There is no way to hand the seat over on purpose while the host is still here.
- One host writer per session. A second host tab is refused.
- A relay fallback is used when a direct connection fails. A TURN server is not set up.
- The host seat is kept per tab. Closing the tab or quitting the browser loses it. A guest that took over keeps the seat in that tab until it closes.
- No account sync between devices yet. Use backup and restore to move scenes.

## Contributing

Got an idea or found a bug? Open an [issue](https://github.com/Akashdeep-Patra/inkflow/issues) or a pull request.

1. Fork the repo and make a branch.
2. Run `bun run typecheck`, `bun run test` and `bun run build` before you open a pull request.
3. Keep the theme tokens and existing UI primitives. Do not add a new color outside `src/client/styles/globals.css`.
4. Write short sentences in code comments and commit messages. Explain why, not what.

## License

[MIT](LICENSE) © 2026 Akashdeep Patra. The Inkflow name and logo belong to the project.

<div align="center">

**Made with 🧡 for people who think with a pen.**

</div>
