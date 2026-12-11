import { create } from 'zustand'

export type SnackbarKind = 'success' | 'error' | 'info' | 'warning'

export type SnackbarItem = {
  id: number
  kind: SnackbarKind
  title: string
  description?: string
  duration: number
}

type SnackbarOptions = {
  description?: string
  duration?: number
}

type SnackbarStore = {
  items: SnackbarItem[]
  push: (kind: SnackbarKind, title: string, options?: SnackbarOptions) => number
  dismiss: (id: number) => void
  success: (title: string, options?: SnackbarOptions) => number
  error: (title: string, options?: SnackbarOptions) => number
  info: (title: string, options?: SnackbarOptions) => number
  warning: (title: string, options?: SnackbarOptions) => number
}

let nextId = 1

const DEFAULTS: Record<SnackbarKind, number> = {
  success: 3200,
  info: 3200,
  warning: 4500,
  error: 6000,
}

function pushItem(
  set: (partial: Partial<SnackbarStore>) => void,
  get: () => SnackbarStore,
  kind: SnackbarKind,
  title: string,
  options?: SnackbarOptions,
): number {
  const id = nextId++
  const item: SnackbarItem = {
    id,
    kind,
    title,
    description: options?.description,
    duration: options?.duration ?? DEFAULTS[kind],
  }
  // Keep one message of each kind on screen; new result replaces the old one.
  set({ items: [...get().items.filter((item) => item.kind !== kind).slice(-2), item] })
  return id
}

/**
 * The one snackbar queue for the app. Code calls useSnackbarStore.getState()
 * or snackbarSuccess() from anywhere, including outside React, and the
 * SnackbarViewport in the root route shows the messages. No React context.
 */
export const useSnackbarStore = create<SnackbarStore>()((set, get) => ({
  items: [],
  push: (kind, title, options) => pushItem(set, get, kind, title, options),
  dismiss: (id) => set({ items: get().items.filter((item) => item.id !== id) }),
  success: (title, options) => pushItem(set, get, 'success', title, options),
  error: (title, options) => pushItem(set, get, 'error', title, options),
  info: (title, options) => pushItem(set, get, 'info', title, options),
  warning: (title, options) => pushItem(set, get, 'warning', title, options),
}))

export function snackbarSuccess(title: string, options?: SnackbarOptions) {
  return useSnackbarStore.getState().success(title, options)
}

export function snackbarError(title: string, options?: SnackbarOptions) {
  return useSnackbarStore.getState().error(title, options)
}

export function snackbarInfo(title: string, options?: SnackbarOptions) {
  return useSnackbarStore.getState().info(title, options)
}

export function snackbarWarning(title: string, options?: SnackbarOptions) {
  return useSnackbarStore.getState().warning(title, options)
}

/**
 * Picks the snackbar tone from the words of a message. Sentences that read as
 * failures ("Could not …", "is not valid", "failed") become errors, hints to
 * the user ("Select … first", "Click a shape …") become warnings, and the
 * rest are confirmations. Used by the one-call flash() helpers.
 */
export function kindForMessage(title: string): SnackbarKind {
  const text = title.trim().toLowerCase()
  if (/^(could not|couldn't|failed|unable|error\b)/.test(text) || /\bfailed\b|not valid|no longer|did not|does not|cannot/.test(text)) {
    return 'error'
  }
  if (/^(select|click|enter|type|draw|double-click)\b/.test(text) || /\bfirst\b.*\.$/.test(text)) {
    return 'warning'
  }
  return 'success'
}
