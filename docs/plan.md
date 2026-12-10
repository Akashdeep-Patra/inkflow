# Excalidraw+ clone — spec, plan and status

Research date: December 2026. Sources: plus.excalidraw.com (pricing, Plus, AI,
comparison table, changelog), the Excalidraw GitHub README, and plus.excalidraw.com/llms.txt.

## What Excalidraw+ includes (research summary)

Pricing: $6 per user/month billed yearly, $7 monthly, 14-day free trial.
Free Excalidraw: full editor, 1 scene, unlimited collaborators, 10 AI requests/day,
PNG/SVG/JSON export, libraries in the browser.

| Area | Excalidraw+ feature |
| --- | --- |
| Create | Infinite canvas, full editor, unlimited cloud scenes, autosync, dashboard, presentations, 4K image uploads |
| Generate | 100 AI requests/day or BYOK: text to diagram, wireframe to code, unlimited Mermaid to Excalidraw, MCP, custom AI settings |
| Collaborate | Invite by link, view-only access, voice hangout and screensharing, comments, live presentations |
| Teams | Accounts, cloud storage, workspaces, user management, collections, REST API |
| Share | Free guest access, PNG/SVG/JSON export, embed and read-only links, slides, live presentations, PDF and PPTX export |
| Libraries | Public libraries, personal library saved on the server, workspace libraries (soon), library search (soon) |
| Latest | Canvas minimap (Alt+M), 2FA, SAML/OIDC SSO, Jira/Confluence, AI connectors, presentation remote |

## Implementation status

Built in this project: React canvas editor + Cloudflare Worker + D1.

### Editor — done
- [x] Hand-drawn rendering with seeded roughness, hachure/cross-hatch/solid fills
- [x] Tools: selection, hand, rectangle, diamond, ellipse, arrow, line, free draw,
      text, laser, eraser, frame, image upload (data URL)
- [x] Move, multi-select with rubber band, resize handles, arrow endpoint drag,
      arrow binding to shapes, layers, lock, duplicate, delete
- [x] Style panel: stroke, background, fill style, stroke width/style, sloppiness,
      corners, arrowheads, font family/size/align, opacity
- [x] Undo/redo history, copy/paste, keyboard shortcuts, grid, snap-to-grid helpers
- [x] Zoom, pan, zoom-to-fit, minimap (Alt+M), dark chrome, canvas background colors
- [x] Autosave to D1 with optimistic version checks and conflict detection
- [x] Export PNG (1x/2x), SVG, `.excalidraw` JSON, clipboard JSON, PDF slides
- [x] Presentation mode from frames, arrow-key navigation, PDF export

### Workspace — done
- [x] Dashboard with thumbnails, search, favorites, relative times
- [x] Collections (create, rename via scene update, delete, move scenes)
- [x] Personal saved library on the server, plus starter shape templates
- [x] Team members, roles (owner/admin/member/viewer), email invites, join links,
      activity log
- [x] Settings: workspace name, theme, default grid, AI model toggle, BYOK flag
- [x] Developer page: API keys shown once, endpoint reference, audit log
- [x] Empty states, loading states, error states, responsive layout

### Collaboration and sharing — done
- [x] Share links with view or edit permission
- [x] Public scene page with no account, read-only enforcement
- [x] Guest editing through an edit link
- [x] Comments with canvas pins, resolve/reopen, delete, author checks
- [x] Presence polling with collaborator cursors and avatars

### AI — done (local generation, server-side quota)
- [x] Text to diagram (prompt parser and automatic layout)
- [x] Mermaid flowchart to native shapes
- [x] Wireframe selection to downloadable HTML prototype
- [x] 100 requests/day quota per workspace, BYOK flag removes the cap
- [x] AI dialog with usage meter and settings guidance

### REST API — done
- [x] Bearer API keys (SHA-256 hashed at rest)
- [x] `/api/v1/scenes` list/create, `/scenes/:id` get/patch/delete
- [x] `/api/v1/scenes/:id/content` get/put
- [x] `/api/v1/scenes/:id/link`, `/collections`, `/users`, `/logs`, `/workspace`
- [x] API docs page with curl example

## Not built (honest gaps)

| Feature | Status |
| --- | --- |
| Voice hangouts and screensharing | Not implemented (needs WebRTC media infrastructure) |
| Real-time CRDT co-editing | Not implemented; polling presence + autosave + version conflict checks only |
| PPTX export | Not implemented; PDF slides are provided instead |
| MCP server and `@excalidraw/cli` | Not implemented; REST API covers automation |
| 2FA, SAML/OIDC SSO, SOC 2 | Not implemented (hosted product concerns) |
| Jira/Confluence, presentation remote | Not implemented |
| 4K image uploads | Images are stored as data URLs, size not capped at 4K |
| Trash/restore | Not implemented; delete is immediate with a confirm |

## Workflow used

1. Research Plus pricing, feature matrix, editor and API docs.
2. Write shared scene/workspace types and the D1 schema.
3. Implement the Worker API: workspaces, scenes, comments, shares, libraries,
   invites, API keys, logs, AI quota, REST v1.
4. Build the canvas renderer (rough shapes, text, arrows, patterns) and geometry helpers.
5. Build the editor: interaction state machine, tools, panels, history, autosave,
   export, presentation, comments, AI, library, sharing.
6. Build the dashboard: scenes, collections, team, settings, developer pages.
7. Add landing, routing, public share route, invite route.
8. Verify: typecheck, build, Worker tests, and manual browser checks
   (dashboard, editor, drawing, text, autosave, share view, comments, AI, PDF builder,
   presentation, settings, team, developer, dark theme).

## Verification

- `bun run typecheck` — passes.
- `bun test` — 8 API tests pass (auth, isolation, sharing, comments, collections,
  invites, API keys, quorum, origins, validation).
- Manual browser checks with the dev server on 127.0.0.1:56329.
- Not verified: PDF opened in a viewer, PPTX (not built), voice/screensharing (not built),
  real multi-user live editing, hosted Freebuff sign-in.
