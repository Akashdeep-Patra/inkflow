import { useEffect, useMemo, useState } from 'react'
import { Library, Plus, Search, Sparkles, Trash2, Workflow, X } from 'lucide-react'

import type { LibraryItem } from '@/shared/types'
import { cn } from '@/client/lib/utils'
import { ScenePreview } from './ScenePreview'

type Filter = 'all' | 'saved' | 'templates'

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'saved', label: 'Saved' },
  { id: 'templates', label: 'Templates' },
]

const TEMPLATES = [
  { id: 'welcome' as const, name: 'Welcome', hint: 'Title, note and two cards', icon: Sparkles },
  { id: 'flow' as const, name: 'Process flow', hint: 'Three connected steps', icon: Workflow },
]

/**
 * Floating shapes library. One button in the top right corner opens a card
 * that lists the built-in templates and the shape packs saved in the library.
 * The card floats over the canvas, as in the reference, so the properties
 * panel never has to change its shape when the library opens.
 */
export function LibraryPanel({
  open,
  onToggle,
  onClose,
  items,
  selectedCount,
  onInsert,
  onDelete,
  onSave,
  onTemplate,
}: {
  open: boolean
  onToggle: () => void
  onClose: () => void
  items: LibraryItem[]
  selectedCount: number
  onInsert: (item: LibraryItem) => void
  onDelete: (item: LibraryItem) => void
  onSave: () => void
  onTemplate: (kind: 'welcome' | 'flow') => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  // Deleting asks inside the card, so no blocking browser dialog covers the
  // canvas. The question clears itself after a few seconds.
  const [confirmId, setConfirmId] = useState<string | null>(null)

  // Every open starts from the full list, not from the last search words.
  useEffect(() => {
    if (open) {
      setQuery('')
      setFilter('all')
    }
    setConfirmId(null)
  }, [open])

  useEffect(() => {
    if (!confirmId) return
    const timer = window.setTimeout(() => setConfirmId(null), 4000)
    return () => window.clearTimeout(timer)
  }, [confirmId])

  const q = query.trim().toLowerCase()
  const saved = useMemo(
    () => (filter === 'templates' ? [] : items.filter((item) => item.name.toLowerCase().includes(q))),
    [filter, items, q],
  )
  const templates = useMemo(
    () => (filter === 'saved' ? [] : TEMPLATES.filter((item) => !q || item.name.toLowerCase().includes(q))),
    [filter, q],
  )
  const empty = saved.length === 0 && templates.length === 0

  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls="shapes-library"
        title="Shapes library"
        className={cn(
          'absolute top-3 right-3 z-[22] inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[13px] font-medium shadow-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none',
          open
            ? 'border-accent/40 bg-accent-soft text-accent-strong hover:bg-accent-soft/80'
            : 'border-line bg-paper text-foreground hover:bg-hover',
        )}
      >
        <Library size={16} strokeWidth={1.9} aria-hidden />
        Library
      </button>

      {open && (
        <div
          id="shapes-library"
          role="dialog"
          aria-label="Shapes library"
          className="absolute top-[52px] right-3 z-[21] flex max-h-[calc(100%-72px)] w-[336px] origin-top-right animate-in flex-col overflow-hidden rounded-xl border border-line bg-paper shadow-lg"
        >
          <div className="flex items-center gap-1 border-b border-line px-3 py-2">
            <h2 className="flex-1 truncate text-[13px] font-semibold tracking-tight text-foreground">Shapes library</h2>
            <button
              type="button"
              onClick={onSave}
              title="Save selection as a shape pack"
              aria-label="Save selection"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Plus size={16} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close library"
              aria-label="Close library"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <X size={16} strokeWidth={1.9} />
            </button>
          </div>

          <div className="px-3 pt-3">
            <div className="relative">
              <Search
                size={15}
                strokeWidth={1.9}
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search shapes and templates…"
                aria-label="Search library"
                className="h-9 w-full rounded-lg border border-line bg-surface pr-8 pl-8 text-[13px] text-foreground transition-colors placeholder:text-muted hover:border-accent/40 focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <X size={13} strokeWidth={2} />
                </button>
              )}
            </div>

            <div role="tablist" aria-label="Library filter" className="mt-2.5 flex gap-1">
              {FILTERS.map((entry) => (
                <button
                  key={entry.id}
                  role="tab"
                  type="button"
                  aria-selected={filter === entry.id}
                  onClick={() => setFilter(entry.id)}
                  className={cn(
                    'h-7 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    filter === entry.id
                      ? 'bg-accent text-white shadow-sm'
                      : 'bg-surface text-muted hover:bg-hover hover:text-foreground',
                  )}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
            {templates.length > 0 && (
              <>
                <h3 className="mb-2 text-[10.5px] font-semibold tracking-[0.07em] text-muted uppercase">Templates</h3>
                <div className="grid grid-cols-2 gap-2">
                  {templates.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onTemplate(item.id)}
                      className="flex flex-col items-start gap-1.5 rounded-lg border border-line bg-card px-2.5 py-2 text-left transition-colors hover:border-accent hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <span className="grid size-7 place-items-center rounded-md bg-surface text-accent-strong dark:bg-hover">
                        <item.icon size={15} strokeWidth={1.9} aria-hidden />
                      </span>
                      <span className="w-full truncate text-xs font-medium text-foreground">{item.name}</span>
                      <span className="w-full truncate text-[10.5px] leading-tight text-muted">{item.hint}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {saved.length > 0 && (
              <>
                <h3
                  className={cn(
                    'mb-2 text-[10.5px] font-semibold tracking-[0.07em] text-muted uppercase',
                    templates.length > 0 && 'mt-3',
                  )}
                >
                  Saved shapes
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {saved.map((item) => (
                    <div key={item.id} className="group/card relative">
                      <button
                        type="button"
                        onClick={() => onInsert(item)}
                        title={`Insert ${item.name}`}
                        aria-label={`Insert ${item.name}`}
                        className="flex w-full flex-col overflow-hidden rounded-lg border border-line bg-card text-left transition-colors hover:border-accent hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <span className="grid h-[70px] w-full place-items-center overflow-hidden border-b border-line bg-canvas p-2">
                          <ScenePreview
                            elements={item.elements}
                            className="grid size-full place-items-center [&_svg]:block [&_svg]:size-full"
                          />
                        </span>
                        <span className="flex min-w-0 items-baseline justify-between gap-1.5 px-2 py-1.5">
                          <span className="min-w-0 truncate text-xs font-medium text-foreground">{item.name}</span>
                          <span className="shrink-0 text-[10.5px] text-muted">{item.elements.length}</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmId(item.id)}
                        title={`Delete ${item.name}`}
                        aria-label={`Delete ${item.name}`}
                        className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-md bg-paper/95 text-muted opacity-0 shadow-sm transition-opacity group-hover/card:opacity-100 hover:bg-danger-soft hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <Trash2 size={13} strokeWidth={1.9} />
                      </button>
                      {confirmId === item.id && (
                        <div className="absolute inset-0 flex flex-col justify-end gap-1.5 rounded-lg bg-paper/95 p-2 backdrop-blur-[1px]">
                          <p className="px-0.5 text-[11px] leading-snug text-foreground">
                            Delete “{item.name}”?
                          </p>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmId(null)
                                onDelete(item)
                              }}
                              className="h-7 flex-1 rounded-md bg-destructive px-2 text-[11px] font-medium text-white transition-colors hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmId(null)}
                              className="h-7 flex-1 rounded-md border border-line bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              Keep
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {empty && (
              <div className="rounded-lg border border-dashed border-line px-3 py-6 text-center">
                <p className="text-xs font-medium text-foreground">Nothing found</p>
                <p className="mt-1 text-[11.5px] leading-snug text-muted">
                  {items.length === 0
                    ? 'Select shapes on the canvas, then save them as a pack.'
                    : 'Try another word, or another filter.'}
                </p>
              </div>
            )}
          </div>

          <div className="border-t border-line p-3">
            <button
              type="button"
              onClick={onSave}
              disabled={selectedCount === 0}
              title="Save the selected shapes as a shape pack"
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-[13px] font-medium text-white shadow-sm transition-colors hover:bg-accent-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none disabled:pointer-events-none disabled:bg-hover disabled:text-muted disabled:shadow-none"
            >
              <Plus size={15} strokeWidth={2} aria-hidden />
              Save selection{selectedCount ? ` (${selectedCount})` : ''}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
