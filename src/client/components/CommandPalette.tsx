import type { ReactNode } from 'react'
import { Icon } from './Icon'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from './ui/command'
import { Dialog, DialogContent } from './ui/dialog'

export type PaletteItem = {
  id: string
  label: string
  hint?: string
  keywords?: string
  shortcut?: string
  icon?: string
  iconNode?: ReactNode
  group?: string
  action: () => void
}

export type Command = PaletteItem

/**
 * Command palette on shadcn Command (cmdk) inside a shadcn Dialog.
 * cmdk owns filtering, keyboard navigation and selection; the app only
 * maps items. Same items API (label/hint/shortcut/icon/group) as before.
 */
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

  // Group items preserving order of first appearance.
  const groups = new Map<string, PaletteItem[]>()
  for (const item of list) {
    const g = item.group ?? 'Other'
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g)!.push(item)
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent
        showCloseButton={false}
        aria-label="Command palette"
        // The palette sits above every other bar, so the backdrop hides the
        // floating toolbar and no control peeks out over the list.
        overlayClassName="z-[100]"
        className="top-[6vh] z-[100] max-h-[70vh] w-[min(640px,92vw)] max-w-none translate-y-0 gap-0 overflow-hidden p-0"
      >
        <Command label="Command palette" className="bg-transparent">
          <CommandInput placeholder="Search commands, scenes, collections…" />
          <CommandList>
            <CommandEmpty>No matching results.</CommandEmpty>
            {Array.from(groups.entries()).map(([group, groupItems]) => (
              <CommandGroup key={group} heading={group}>
                {groupItems.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={`${item.label} ${item.hint ?? ''} ${item.keywords ?? ''} ${item.group ?? ''}`}
                    onSelect={() => {
                      item.action()
                      onClose()
                    }}
                  >
                    {(item.iconNode || item.icon) && (
                      <span
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-surface text-accent"
                        aria-hidden="true"
                      >
                        {item.iconNode ?? <Icon name={item.icon!} size={16} />}
                      </span>
                    )}
                    <span className="flex-1 text-[13.5px]">{item.label}</span>
                    {item.hint && <span className="text-[11.5px] text-muted">{item.hint}</span>}
                    {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          <div
            className="flex flex-wrap gap-3.5 border-t border-line px-3.5 py-2 text-[11px] text-muted"
            role="note"
          >
            <span>↑↓ navigate</span>
            <span>↵ run</span>
            <span>tab/esc close</span>
            <span>home/end jump</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
