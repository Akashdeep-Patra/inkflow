# Inkflow Feature Parity Plan (Excalidraw-style)

Scope: local-first PWA. No AI features. No required backend for core drawing.
Backend (Cloudflare worker) is optional for sync/share and is already present.

## 1. Drawing tools

| Feature | Status | Notes / Plan |
|---|---|---|
| Rectangle, diamond, ellipse | Done | |
| Arrow, line | Done | Add elbow (orthogonal) arrows |
| Free-draw | Done | |
| Text | Done | Add sticky notes (text + colored bg) |
| Eraser | Done | |
| Frame | Done | |
| Laser pointer | Done | |
| Image import | Done | Add crop and resize handles polish |
| Sticky notes | Missing | New element type `note` (rectangle + text + fill) |
| Elbow arrows | Missing | New arrow routing mode |
| Charts (paste data) | Missing | Parse TSV/CSV into bar/line/radar shapes |
| Web embeds | Missing (optional) | iframe embeds; local-only preview |

## 2. Canvas behavior

| Feature | Status | Notes / Plan |
|---|---|---|
| Infinite canvas, pan, zoom | Done | |
| Grid + snap | Done | Add snap to objects |
| Minimap | Done | |
| Undo/redo | Done | |
| Copy/paste/duplicate | Done | |
| Multi-select, rubber band | Done | |
| Lock elements | Partial (`locked` field) | Add lock/unlock UI |
| Group/ungroup | Missing | Add `groupIds` to elements; group transform |
| Align/distribute | Missing | Selection toolbar actions |
| Z-order (front/back) | Missing | Bring to front/back commands |
| Flip horizontal/vertical | Missing | Transform on selection |
| Hyperlinks on elements | Missing | Add `link` field; open on ctrl+click |
| Flowchart keyboard (Ctrl+arrows) | Missing | Add node creation via arrows |
| Binding arrows to shapes | Done | Improve re-binding on move |

## 3. Styling and appearance

| Feature | Status | Notes / Plan |
|---|---|---|
| Stroke/fill color, width, style | Done | |
| Fill styles (hachure/solid/cross) | Done | |
| Roughness, opacity, roundness | Done | |
| Font family/size/weight/style | Done | |
| Letter spacing, line height, align | Done | |
| Dark mode | Done | |
| Theme-sensitive canvas elements | Done | Just completed |
| Custom color picker (hex) | Missing | Add hex input to color popovers |
| More fonts | Partial | Add serif/sans/mono/hand options |

## 4. Files and data

| Feature | Status | Notes / Plan |
|---|---|---|
| Save to IndexedDB | Done | |
| Optional disk folder | Done | |
| .excalidraw JSON export/import | Missing | Add import/export of scene JSON |
| Embed scene in PNG/SVG | Missing | Store scene data in image metadata |
| Auto-save | Done | |
| Version history | Missing | Store snapshots in IndexedDB; restore |
| Templates (welcome/flow) | Done | Add more templates |

## 5. Libraries

| Feature | Status | Notes / Plan |
|---|---|---|
| Save selection to library | Done | |
| Import/export library | Missing | JSON import/export |
| Browse community libraries | Missing (online) | Fetch from libraries.excalidraw.com (optional) |

## 6. Sharing and collaboration

| Feature | Status | Notes / Plan |
|---|---|---|
| Share link (view/edit) | Done (backend) | |
| Comments | Done | |
| Real-time collaboration | Not applicable (no backend) | Optional: peer-to-peer via WebRTC |
| Voice chat | Not applicable | |
| Presentation mode | Done | |
| Read-only links | Done (backend) | |
| Embed code | Done (share dialog) | |

## 7. Organization

| Feature | Status | Notes / Plan |
|---|---|---|
| Collections | Done | |
| Favorites | Done | |
| Search scenes | Missing | Add search input in dashboard |
| Tags | Missing | Add tags to scenes |
| Folders/nested collections | Missing | Optional |

## 8. Productivity and UI

| Feature | Status | Notes / Plan |
|---|---|---|
| Command palette | Done | |
| Keyboard shortcuts | Done | |
| Breadcrumbs | Done | |
| Tooltips | Done | |
| Desktop-only blocker | Done | |
| PWA / offline | Done | |
| Zen mode (hide UI) | Missing | Toggle to hide panels |
| Fullscreen | Done | |
| Guided tour | Done | |
| Localization (i18n) | Missing | Add language files |
| Settings (grid default, theme) | Partial | Expand settings panel |

## 9. Export

| Feature | Status | Notes / Plan |
|---|---|---|
| PNG, SVG, PDF, JPEG, WebP | Done | |
| Export selected only | Missing | Add option in export panel |
| Export with/without background | Missing | Add option |
| Export dark mode | Missing | Render with dark theme |

## 10. Not included (by choice)

- AI features (excluded by product decision).
- Account/auth (local-first; optional backend present).
- Real-time multi-user editing (requires backend; can be added later).

## Implementation phases

### Phase 1 (quick wins)
- Lock/unlock elements UI.
- Z-order commands.
- Flip horizontal/vertical.
- Export selected only + background toggle + dark mode export.
- Scene search in dashboard.
- Zen mode toggle.

### Phase 2 (structure)
- Group/ungroup.
- Align/distribute toolbar.
- Snap to objects.
- Elbow arrows.
- Sticky notes element.
- Hyperlinks on elements.
- JSON import/export + embed scene in PNG/SVG.
- Version history (snapshots).

### Phase 3 (content)
- Charts from pasted data.
- More templates.
- Custom color hex input.
- Import/export libraries.
- Web embeds (optional).

### Phase 4 (polish)
- Flowchart keyboard shortcuts.
- Localization (i18n).
- Community library browsing (online).
- Peer-to-peer collaboration (optional).

## Local-first notes

- All core features must work offline with IndexedDB.
- Optional disk folder sync already supported.
- Sharing uses existing backend; keep optional.
- No feature may require a network call for basic drawing.