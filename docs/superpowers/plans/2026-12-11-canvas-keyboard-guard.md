# Canvas Keyboard Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Typing in any field never fires a canvas shortcut, following the Excalidraw model, and every editor action is browser-tested end to end.

**Architecture:** One shared guard module (`src/client/lib/keyboard.ts`) with two checks copied from Excalidraw — `isWritableElement(target)` (input, textarea, select, contentEditable) and `isInputLike(target)` (writable plus button/label/slider chrome). Every global key listener bails at the top when the target is writable, except Escape, which finalises the edit. The canvas editor additionally bails when a text box is open (`editing` state) because the textarea lags focus in some flows, and blocks browser zoom (`Ctrl/Cmd + -/=`) even while typing.

**Tech Stack:** React + TanStack Router, Tailwind tokens (orange-gold light theme), `agent-browser` for end-to-end tests, `bun test` / `bun run typecheck` / `bun run test:e2e` / `bun run build` for local checks.

**Spec:** User request 2026-12-11 — "anything i type is triggering a shortcut in canvas, create a plan how excalidraw does this and implement the same design … and test end to end all Editor actions nodes using browser".

## How Excalidraw does it (source verified)

Excalidraw's `App.tsx` `onKeyDown` starts with two early returns, before any tool, zoom or delete handling:

1. **CapsLock fix** — normalises `event.key` when CapsLock inverts letters.
2. **Browser-zoom block** — `Ctrl/Cmd + - / =` is `preventDefault`ed when the target is writable, so the browser does not zoom the page while you type.
3. **Writable bail** — `if (isWritableElement(event.target) && event.key !== KEYS.ESCAPE) return;` plus a second bail `if (isArrowKey(event.key) && isInputLike(event.target)) return;` so arrow keys move between buttons, not the selection.
4. **Inside the WYSIWYG text editor** (`textWysiwyg.tsx`) only a named allow-list runs: zoom in/out/reset, font size, auto-resize shortcut, Escape to submit. Everything else is left to the textarea.
5. **Editing state** — `isEditingTextContent()` (`state.editingTextElement` set) blocks history capture so typing cannot split into undo steps.

Root cause in Inkflow today: the editor handler already had a `typing` check, but it ran *after* the presenting block and after the Space-pan `preventDefault`; the second editor listener at line 352 only excluded `INPUT`/`TEXTAREA` for `?` (not `SELECT`, not contentEditable, not `editing` state); and no shared guard existed, so each listener invented its own rule. Escape while editing also fell through to the canvas Escape branch (deselect + reset tool) instead of only closing the text edit.

## File structure

- Create: `src/client/lib/keyboard.ts` — `isWritableElement`, `isInputLike`, `isArrowKey`, `overlayOpen`, `shouldBailCanvasKeys(event, editing)`.
- Modify: `src/client/components/Editor.tsx` — use the guard in both listeners and in the textarea `onKeyDown` (stopPropagation stays).
- Modify: `src/client/components/Dashboard.tsx`, `src/client/components/GuidedTour.tsx`, `src/client/components/Banner.tsx`, `src/client/components/DashboardContent.tsx` — use the guard for `?`, tour arrows and Escape.
- Create: `tests/keyboard.test.ts` — unit tests for the guard predicates with fake targets.

## Global Constraints

- No Context API anywhere. Server state uses framework primitives (TanStack Router loaders / React Query style), global UI state uses zustand stores (`dashboard`, `shell`).
- One shared shell in the pathless layout route `_shell.tsx` with `<Outlet />`; URL is the source of truth (`viewFromPath`).
- Light theme is orange-gold tokens only (`globals.css`); no hardcoded colours; dark theme unchanged.
- No AI features. Desktop only. Simple English (ASD-STE100) in user-facing text.
- Every change: browser test with `agent-browser`, then `bun run typecheck && bun test && bun run test:e2e && bun run build`, then commit and publish the preview environment only (new `requestId` each deploy; production untouched).

## Review Focus

- Typing `r e v a c t` etc. inside an open text box must not switch tools — most likely failure, tested in Task 4 step 1.
- `?` typed in the scene-title input must not open help — tested in Task 4 step 3.
- Escape inside the text box must close only the edit, keep the selection and tool — tested in Task 4 step 2.
- `Ctrl/Cmd + -` while typing must not zoom the browser page nor the canvas — tested in Task 4 step 4.
- A select element (properties panel) with focus must swallow letter keys — covered by unit test Task 1.

---

### Task 1: Shared keyboard guard module

**Files:**
- Create: `src/client/lib/keyboard.ts`
- Test: `tests/keyboard.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `isWritableElement(target: EventTarget | null): boolean`, `isInputLike(target: EventTarget | null): boolean`, `isArrowKey(key: string): boolean`, `overlayOpen(): boolean`, `shouldBailCanvasKeys(event: KeyboardEvent, editing: boolean): boolean`.

- [ ] **Step 1: Write the failing test**

```ts
import { isWritableElement, isInputLike, shouldBailCanvasKeys } from '../src/client/lib/keyboard'
// fake targets built with Object.create on the real prototypes is not
// available in bun test; use plain tagName-shaped objects cast as EventTarget.
```

Assertions: `TEXTAREA`, `INPUT`, `SELECT`, contentEditable div → writable true; `BUTTON`, plain `DIV` → writable false, inputLike true for `BUTTON`; `shouldBailCanvasKeys` true for a letter key with writable target, false for `Escape`, true when `editing` is true even for a body target, false for a letter key on body with `editing` false.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/keyboard.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/client/lib/keyboard.ts`**

Copy Excalidraw's predicate shape: writable = `INPUT | TEXTAREA | SELECT | isContentEditable`; inputLike = writable plus nearest `button, label, [role=slider], [role=combobox]` via `closest`; `shouldBailCanvasKeys` returns true when writable and key is not `Escape`, or when `editing` is true and key is not `Escape`, or when the key is an arrow and the target is inputLike.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/keyboard.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/client/lib/keyboard.ts tests/keyboard.test.ts
git commit -m "feat: add shared canvas keyboard guard"
```

### Task 2: Apply the guard in the Editor

**Files:**
- Modify: `src/client/components/Editor.tsx` (listener at ~line 1364, listener at ~line 352, textarea `onKeyDown` at ~line 2346)

**Interfaces:**
- Consumes: `shouldBailCanvasKeys`, `isWritableElement`, `isInputLike`, `overlayOpen` from Task 1.
- Produces: no shortcut fires while typing; Escape closes only the text edit.

- [ ] **Step 1: Rewire the main handler**

Move the bail to the very top (before presenting handling except Escape-in-presenting), replace the local `typing` computation with `shouldBailCanvasKeys(event, editingRef.current)`, keep Space-pan only when not bailing, keep the browser-zoom block for `Ctrl/Cmd + - =` ahead of the bail so zoom never leaks into the page. Add an `editingRef` mirror so the listener sees live editing state without re-binding.

- [ ] **Step 2: Rewire the `?` / palette listener**

Replace the inline `instanceof` checks with `isWritableElement(e.target)`; palette `Cmd/Ctrl+K` still works everywhere (it is a mod shortcut, not a letter tool).

- [ ] **Step 3: Typecheck**

Run: `bun run typecheck`
Expected: PASS, no errors.

- [ ] **Step 4: Commit**

```bash
git add src/client/components/Editor.tsx
git commit -m "fix: stop canvas shortcuts while typing"
```

### Task 3: Apply the guard in the other global listeners

**Files:**
- Modify: `src/client/components/Dashboard.tsx` (`?` handler), `src/client/components/GuidedTour.tsx` (arrows/Enter), `src/client/components/Banner.tsx` (Escape), `src/client/components/DashboardContent.tsx` (restore-menu Escape)

**Interfaces:**
- Consumes: `isWritableElement`, `isInputLike` from Task 1.
- Produces: no global listener reacts to keys typed in a field, except Escape which still closes its own surface.

- [ ] **Step 1: Guard each listener**

Dashboard `?` uses `isWritableElement`; GuidedTour arrows/Enter bail when writable (Escape still closes the tour); Banner and restore-menu Escape keep working (Escape is the exempt key everywhere).

- [ ] **Step 2: Typecheck and unit tests**

Run: `bun run typecheck && bun test`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/client/components/Dashboard.tsx src/client/components/GuidedTour.tsx src/client/components/Banner.tsx src/client/components/DashboardContent.tsx
git commit -m "fix: guard global key listeners while typing"
```

### Task 4: End-to-end browser test of every editor action

**Files:** none (test only, dev server on `127.0.0.1:5174`, sessions `kbd-a` / `kbd-b`).

**Interfaces:**
- Consumes: dev server + `agent-browser` (`open`, `eval`, `press`, `keyboard type`, `screenshot`).
- Produces: a pass/fail record per action, screenshots in `/tmp`.

- [ ] **Step 1: Typing in a text box fires no tool switch**

Open text tool, place a box, type `revacthpodlk9` (every tool letter). Assert: textarea still open, value equals typed string, active tool still select, no shape created.

- [ ] **Step 2: Escape inside the text box**

Press Escape. Assert: editor closes, text kept, selection/tool unchanged, canvas Escape did not also clear selection.

- [ ] **Step 3: Title field swallows letters**

Focus the scene-title input, type `?rvt`. Assert: title shows the characters, help panel did not open, tool unchanged.

- [ ] **Step 4: Zoom block while typing**

In the text box press `Ctrl+-` and `Ctrl+=`. Assert: no page zoom, no canvas zoom change, characters unchanged.

- [ ] **Step 5: All tools still work from the canvas**

With focus on the canvas (click empty area first): each primary tool key (`h v r d o a l p t e`) activates its tool; `9` opens the image picker path; draw a rectangle, ellipse, diamond, arrow, line, freedraw stroke and frame by PointerEvent drags; double-click a shape edits its text; bucket fill, eraser drag, lasso, laser, hand pan, Space pan all respond.

- [ ] **Step 6: Selection and edit actions**

Select all (`Cmd/Ctrl+A`), copy/paste, duplicate (`Cmd/Ctrl+D`), cut, delete (`Delete`/`Backspace`), arrow-key nudge (1 px, Shift 10 px), lock, bring-to-front / send-to-back, undo/redo (`Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z`), grid toggle (`Cmd/Ctrl+G`), zoom in/out/reset (`Cmd/Ctrl` `+` `-` `0`), minimap (`Alt+M`), snap-to-shape (`Shift+X`), help (`?` on canvas), palette (`Cmd/Ctrl+K`). Assert element count and positions in IndexedDB after each.

- [ ] **Step 7: Panels and nodes**

Scene menu, properties panel (stroke/fill/font changes apply to selected node), library panel save/insert, comments panel add, share dialog, export menu (PNG/SVG/JSON trigger downloads), present mode arrows, zen mode, theme toggle. Assert each opens, does its one job, and closes with Escape or its button.

- [ ] **Step 8: Local checks, commit, publish**

Run: `bun run typecheck && bun test && bun run test:e2e && bun run build`
Expected: all pass. Commit. Clean `dist` junk (`dist/server/assets`, `dist/client/.assetsignore`, `dist/client/e2e-backup-test`, `dist/server/index.js.map`, `e2e-backup-test`), rebuild, deploy preview with a new `requestId`, verify the live preview URL loads and typing works there. Production untouched.

## Self-review

- Every spec line maps to a task: Excalidraw model → header + Task 1; editor fix → Task 2; other listeners → Task 3; full browser test → Task 4 steps 1–7; checks + publish → Task 4 step 8.
- Type names match across tasks (`shouldBailCanvasKeys(event, editing)` used consistently).
- No code body is written in the plan except the test shape; signatures and assertions carry the decisions.
