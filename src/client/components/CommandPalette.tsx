import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icon'

export type PaletteItem = {
  id: string
  label: string
  hint?: string
  keywords?: string
  shortcut?: string
  icon?: string
  group?: string
  action: () => void
}

export type Command = PaletteItem

export function CommandPalette({
  open,
  onClose,
  items,
  commands,
}: {
  open: boolean
  onClose: () => void
  items?: PaletteItem[]
  commands?: PaletteItem[]
}) {
  const list = items ?? commands ?? []
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
      const t = window.setTimeout(() => inputRef.current?.focus(), 0)
      return () => window.clearTimeout(t)
    }
    return
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return list
    return list.filter((c) => {
      const hay = `${c.label} ${c.hint ?? ''} ${c.keywords ?? ''} ${c.group ?? ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [list, query])

  // Group items preserving order of first appearance.
  const groups = useMemo(() => {
    const map = new Map<string, PaletteItem[]>()
    for (const item of filtered) {
      const g = item.group ?? 'Other'
      if (!map.has(g)) map.set(g, [])
      map.get(g)!.push(item)
    }
    return Array.from(map.entries())
  }, [filtered])

  // Flat index for keyboard nav.
  const flat = filtered

  useEffect(() => {
    setActive(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActive((i) => (flat.length ? (i + 1) % flat.length : 0))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActive((i) => (flat.length ? (i - 1 + flat.length) % flat.length : 0))
      } else if (e.key === 'Home') {
        e.preventDefault()
        setActive(0)
      } else if (e.key === 'End') {
        e.preventDefault()
        setActive(flat.length ? flat.length - 1 : 0)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        const cmd = flat[active]
        if (cmd) {
          cmd.action()
          onClose()
        }
      } else if (e.key === 'Tab') {
        e.preventDefault()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, flat, active, onClose])

  // Scroll active into view.
  useEffect(() => {
    if (!open || !listRef.current) return
    const el = listRef.current.querySelector(`[data-idx="${active}"]`) as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  if (!open) return null

  const activeId = flat[active]?.id ? `palette-opt-${flat[active].id}` : undefined

  return (
    <div
      className="modal-backdrop command-palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
    >
      <div
        className="command-palette"
        role="combobox"
        aria-expanded="true"
        aria-haspopup="listbox"
        aria-controls="command-palette-list"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="command-palette-search">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            className="command-palette-input"
            placeholder="Search commands, scenes, collections…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search commands, scenes, and collections"
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            role="searchbox"
          />
          {query && (
            <button
              className="icon-button tiny"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
        <ul
          id="command-palette-list"
          ref={listRef}
          className="command-palette-list"
          role="listbox"
          aria-label="Commands"
        >
          {filtered.length === 0 && (
            <li className="command-palette-empty" role="option" aria-disabled="true">
              No matching results.
            </li>
          )}
          {groups.map(([group, groupItems]) => (
            <li key={group} className="command-palette-group" role="presentation">
              <div className="command-palette-group-label" role="presentation">
                {group}
              </div>
              <ul role="group" aria-label={group} className="command-palette-group-items">
                {groupItems.map((item) => {
                  const idx = flat.indexOf(item)
                  const isActive = idx === active
                  return (
                    <li
                      key={item.id}
                      id={`palette-opt-${item.id}`}
                      role="option"
                      aria-selected={isActive}
                      data-idx={idx}
                      className={`command-palette-item ${isActive ? 'active' : ''}`}
                      onMouseEnter={() => setActive(idx)}
                      onClick={() => {
                        item.action()
                        onClose()
                      }}
                    >
                      {item.icon && (
                        <span className="command-palette-icon" aria-hidden="true">
                          <Icon name={item.icon} size={16} />
                        </span>
                      )}
                      <span className="command-palette-label">{item.label}</span>
                      {item.hint && <span className="command-palette-hint">{item.hint}</span>}
                      {item.shortcut && <kbd className="command-palette-shortcut">{item.shortcut}</kbd>}
                    </li>
                  )
                })}
              </ul>
            </li>
          ))}
        </ul>
        <div className="command-palette-footer" role="note">
          <span>↑↓ navigate</span>
          <span>↵ run</span>
          <span>tab/esc close</span>
          <span>home/end jump</span>
        </div>
      </div>
    </div>
  )
}