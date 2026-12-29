# Full-coverage MCP: design, plan, and tests

## Problem

Inkflow keeps scenes in the browser's IndexedDB. The first MCP server exposed
commands that read and wrote a separate `FileSceneStore` in a temporary folder.
Those tools could not see real scenes, the open editor, exports, collections,
comments, settings, backups, or live sessions.

## Goal

Give MCP clients the same capabilities as the browser app. A tool call must act
on the real data and the real editor. No second copy of scenes and no server
database.

## Architecture

```
MCP client (stdio bridge or HTTP)
        |
        v
  /mcp  ->  browserCommands  ->  AgentBridge.request()
                                  |
                         WebSocket /api/agent
                                  |
                      browser tab (one connection)
                        |                     |
                  AgentHost              Editor instance
                (workspace, IndexedDB)   (live scene, undo, view, live session)
```

### Server side

- `src/server/agentBridge.ts` — `AgentBridge` owns the `/api/agent` WebSocket
  server, connected browser clients, and pending request/response pairs.
  - It upgrades only `/api/agent`; live-collab upgrades still go to
    `SessionManager`.
  - It checks Origin: same host or loopback only. Other origins get HTTP 403.
  - Each tab sends `hello`/`view` messages with `{ view, sceneId }`.
  - `target: "editor"` goes to an editor tab, preferring the requested
    `sceneId`. Other commands go to the latest active tab, also preferring an
    editor tab with a matching `sceneId`.
  - Requests time out after 30 seconds by default. A closed tab rejects its
    pending requests.
  - `status()` reports connection count, editor state, and client views.
- `src/server/browserCommands.ts` — 80 MCP tools. Each tool validates input with
  Zod, forwards the parsed arguments through `AgentBridge`, and returns the
  browser result. `app_status` is answered directly from `bridge.status()`.
  `version` stays server-side.
- `src/server/index.ts` — default registry registers browser tools plus
  `version`, attaches the bridge in `onUpgrade`, and closes it on idle/server
  shutdown. `INKFLOW_NO_INSTANCE=1` lets tests start a server without writing
  `~/.inkflow/instance.json`.
- `src/server/cli.ts` — no longer registers the legacy file-store commands.
  `FileSceneStore`, `sceneCommands`, and `extendedCommands` remain in the repo
  for compatibility and their existing tests, but the shipping server uses the
  browser-backed registry.

### Browser side

- `src/client/lib/agentBridge.ts` — one reconnecting WebSocket per tab. Stores
  shell and editor handler sets, dispatches incoming requests to the right
  handler, and sends the result or error back. It waits two animation frames
  after a command before answering, so React has committed state before the
  next tool call reads it. A timer fallback keeps hidden tabs responsive.
- `src/client/components/AgentHost.tsx` — mounted once in the root document.
  Registers the shell handlers and uses `api` (IndexedDB) for workspace,
  scenes, collections, libraries, comments, settings, and backups.
  - `open_scene` and `open_view` schedule router navigation after the response.
  - `delete_scene` leaves the editor route when the deleted scene is open.
  - ZIP backup uses the existing `backupToZip` / `parseBackupZip` functions.
- `src/client/components/Editor.tsx` — registers 54 editor handlers against the
  live React state, refs, `commit`, `undo`/`redo`, clipboard, presentation,
  style, view, settings, and collab helpers. `get_scene` and `update_scene` are
  shared: the editor answers them for its open scene so live state wins.
  - Agent edits share the same history stack and lock rules as the UI.
  - `startSession`/`addInvite` now return their session/invite data.
  - `set_theme` saves pending edits before switching, because the editor
    reloads the saved scene on theme change.
- `src/client/lib/agentOps.ts` — pure element operations: type normalization,
  element creation, patch with lock protection, move, resize, rotate, align,
  distribute, layer order, duplicate, delete, and import from arrays, scene
  files, or legacy node lists.
- `src/client/lib/export.ts` — `buildSceneExport` returns JSON, `.inkflow`,
  SVG, PNG, JPEG, WebP, and PDF as `{ format, mimeType, filename, encoding,
  content, bytes }` with `utf8` text or `base64` bytes. UI download functions
  still work as before.

## Command set (80 tools + `version`)

### App and workspace

`app_status`, `get_workspace`, `list_scenes`, `get_scene`, `create_scene`,
`update_scene`, `delete_scene`, `duplicate_scene`, `move_scene`, `open_scene`,
`open_view`

### Collections, library, comments

`list_collections`, `create_collection`, `rename_collection`,
`delete_collection`, `list_library`, `save_to_library`, `delete_library`,
`insert_library_item`, `save_selection_to_library`, `list_comments`,
`add_comment`, `update_comment`, `delete_comment`

### Settings and backups

`get_settings`, `set_settings`, `create_backup`, `restore_backup`,
`export_backup_zip`, `restore_backup_zip`

### Editor state and actions

`get_editor_state`, `run_editor_action`, `set_tool`, `select_elements`,
`select_all`, `clear_selection`, `get_selection`, `add_element`, `add_elements`,
`update_elements`, `delete_elements`, `delete_selection`, `duplicate_elements`,
`move_elements`, `resize_elements`, `rotate_elements`, `align_elements`,
`distribute_elements`, `set_style`, `lock_elements`, `set_scene_lock`,
`layer_order`, `undo`, `redo`, `copy_selection`, `cut_selection`,
`paste_clipboard`, `add_template`, `import_scene_data`, `import_mermaid`,
`generate_diagram`, `export_wireframe_html`

### Exports, presentation, view and theme

`export_scene`, `start_presentation`, `set_presentation_slide`,
`end_presentation`, `set_view`, `set_grid_size`, `set_minimap`, `set_zen`,
`set_properties_panel`, `set_theme`, `toggle_fullscreen`

### Live collaboration and share tunnels

`start_live_session`, `get_live_session`, `end_live_session`,
`create_live_invite`, `list_live_invites`, `revoke_live_invite`, `take_host`,
`get_share_tunnel`, `start_share_tunnel`, `stop_share_tunnel`

`start_live_session` starts the share tunnel when needed and returns
`shareBaseUrl` and `tunnel`. Guest links from `create_live_invite` and
`get_live_session` use the tunnel base URL. The tunnel tools work without a
browser tab and accept `provider`: `auto`, `cloudflared`, `localhostrun`,
`localtunnel`, `direct`, or `local`.

## Limits and rules

- A browser tab with the app open is required. Without a tab, tools return
  "Open Inkflow in a browser tab first." Editor-only tools ask for an open
  scene in the editor.
- Editor commands act on the scene open in the active editor tab. Use
  `open_scene` first. Other tabs can still answer workspace commands, and the
  matching editor tab wins for shared scene commands.
- Locked elements and a locked scene reject edits. Unlock them first.
- Guest live sessions cannot export, share, copy images, or save to the
  library. Guest-scoped tools return a clear error.
- Large exports use the browser canvas. PNG, JPEG, WebP, and PDF need a browser
  tab; JSON, `.inkflow`, and SVG are generated by the same browser code path.
- If the daemon idled the server down, the first request wakes it. The browser
  bridge reconnects; retry the tool call if it ran during the wake gap.
- MCP tool lists are read from `/mcp`. After an upgrade, refresh or approve the
  changed tool list in the MCP client.

## Test plan and results

### Unit tests (Vitest, 27 files, 106 tests)

- `tests/server/agentBridge.test.ts` — no-browser errors, editor vs latest-tab
  routing, sceneId preference, browser error forwarding, timeout, tab-close
  rejection, cross-origin 403, clean close.
- `tests/server/browserCommands.test.ts` — `app_status` local answer, full tool
  names, schema validation, target/sceneId forwarding, bridge error results.
- `tests/server/mcpHttp.test.ts` — real `/mcp` HTTP endpoint with `initialize`,
  `tools/list`, `version`, no-browser error, then a fake WebSocket browser tab
  handling `create_scene`, `get_scene`, `get_editor_state`, `add_element`,
  `delete_scene`, including a dashboard to editor view switch.
- `tests/client/agentOps.test.ts` — type aliases and fresh ids, locked patch
  protection, move/resize/rotate, align/distribute math, layer reorder,
  duplicate/delete, imports from arrays, scene files, and legacy nodes.
- `tests/client/exportData.test.ts` — JSON/`.inkflow` payloads, SVG text,
  empty-raster errors, slide grouping by frame, base64 helper.

### End-to-end tests (Playwright, Chromium, 13 tests)

Playwright now starts its own server on `127.0.0.1:47831` (override with
`INKFLOW_E2E_PORT`), with `INKFLOW_TOKEN=e2e-token`,
`INKFLOW_NO_DAEMON_CHECK=1`, `INKFLOW_NO_INSTANCE=1`, and one worker so the
single bridge routes to the test's tab. It starts the domain gateway on the
next port (`47832`) and never touches the user's daemon or instance file.

`e2e/mcp.spec.ts` covers:

1. MCP initialize, tool list, and `version`.
2. Real editor flow: create scene with content, open editor, add/update/align/
   distribute elements, style selection, lock/unlock, move, layer order,
   duplicate/undo/redo/delete, live `get_scene`, JSON/SVG/PNG/JPEG/PDF exports,
   wireframe HTML, autosave, return to dashboard, read persisted IndexedDB
   scene, rename/favorite/search, delete scene.
3. Editor extras: templates, Mermaid import, legacy scene import, generated
   diagram, tools, selection/resize/rotate/copy/paste/cut/delete, save
   selection to library and insert it, view/zoom/grid/minimap/zen/properties,
   theme with pending-save safety, `run_editor_action`, scene lock, and
   presentation controls.
4. Workspace flow: collections create/rename/delete, scene create/duplicate/
   delete/move, comments add/update/resolve/delete, library save/list/delete,
   settings get/set, full backup and ZIP backup/restore, `open_scene`,
   `open_view`.
5. Live session: start, host state, invite create/list, guest tab joins through
   the invite URL, presence count, revoke, end, and cleanup.

`e2e/domains.spec.ts` opens the app on `app.inkflow.com` and `docs.inflow.com`
through the domain gateway (with Chromium host resolver rules), then drives the
same MCP bridge and editor over the WebSocket proxy.

Existing `e2e/app.spec.ts`, `e2e/ui.spec.ts`, and `e2e/daemon.spec.ts` still
pass with the new server.

### Commands run

- `bun run typecheck`
- `bun run test` — 24 files, 89 tests passing
- `bun run build`
- `bun run test:e2e` — 13 tests passing

## Files added or changed

Added:
- `src/server/agentBridge.ts`
- `src/server/browserCommands.ts`
- `src/client/lib/agentBridge.ts`
- `src/client/lib/agentOps.ts`
- `src/client/components/AgentHost.tsx`
- `tests/server/agentBridge.test.ts`
- `tests/server/browserCommands.test.ts`
- `tests/client/agentOps.test.ts`
- `tests/client/exportData.test.ts`
- `docs/mcp-full-coverage.md`

Changed:
- `src/server/index.ts`, `src/server/cli.ts`, `src/server/mcpAdapter.ts`
- `src/client/components/Editor.tsx`, `src/client/components/ShareDialog.tsx`
- `src/client/lib/export.ts`
- `src/routes/__root.tsx`
- `tests/server/mcpHttp.test.ts`
- `e2e/mcp.spec.ts`, `playwright.config.ts`
- `README.md`, `docs/architecture.md`
