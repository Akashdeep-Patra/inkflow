/**
 * One place decides whether a key press belongs to a field or to the canvas.
 *
 * This copies the Excalidraw model: its key handler returns early when the
 * event target is a writable field (input, textarea, select, editable div),
 * with Escape as the only key that still reaches the editor, so Escape can
 * finish an edit. Arrow keys also bail on input-like chrome (buttons,
 * labels, sliders, comboboxes) so they move focus between controls instead
 * of moving shapes. Every global key listener in the app uses these checks,
 * so typing never fires a canvas shortcut.
 */

type TargetLike = {
  tagName?: string
  isContentEditable?: boolean
  closest?: (selector: string) => unknown
}

function asTargetLike(target: EventTarget | null): TargetLike | null {
  return target && typeof target === 'object' ? (target as TargetLike) : null
}

/** True when the user is typing in a field: input, textarea, select, or an editable div. */
export function isWritableElement(target: EventTarget | null): boolean {
  const t = asTargetLike(target)
  if (!t) return false
  if (t.isContentEditable) return true
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'
}

/** Writable fields plus button/label/slider chrome that owns arrow keys. */
export function isInputLike(target: EventTarget | null): boolean {
  if (isWritableElement(target)) return true
  const t = asTargetLike(target)
  if (!t || typeof t.closest !== 'function') return false
  return !!t.closest('button, label, [role="slider"], [role="combobox"], [role="spinbutton"]')
}

export function isArrowKey(key: string): boolean {
  return key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight'
}

/** A dialog, menu or popover owns the keyboard while it is open. */
export function overlayOpen(): boolean {
  return !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')
}

/**
 * True when a field has focus right now, even if this event's target is the
 * body (some synthetic or fast events lag the DOM target). This is the
 * second half of the Excalidraw guard: the canvas yields to the focused
 * field, not just to the element the event came from.
 */
export function activeIsWritable(): boolean {
  if (typeof document === 'undefined') return false
  return isWritableElement(document.activeElement)
}

/**
 * The single bail-out every canvas key handler runs first.
 * Returns true when the key belongs to the field, not the canvas:
 * - any key (except Escape) while typing in a writable field, while a
 *   field has focus (`activeIsWritable`), or while a canvas text box is
 *   open (`editing`) — the textarea lags focus in some flows, so state
 *   and focus are checked as well as the DOM target;
 * - arrow keys while focus sits on input-like chrome.
 */
export function shouldBailCanvasKeys(event: KeyboardEvent, editing: boolean): boolean {
  if (event.key === 'Escape') return false
  if (editing) return true
  if (isWritableElement(event.target)) return true
  if (activeIsWritable()) return true
  if (isArrowKey(event.key) && isInputLike(event.target)) return true
  return false
}
