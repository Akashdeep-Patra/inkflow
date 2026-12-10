import { useEffect, useRef, useState, type ReactNode } from 'react'

export function Menu({
  trigger,
  children,
  align = 'end',
  className = '',
}: {
  trigger: (props: { onClick: () => void; open: boolean }) => ReactNode
  children: ReactNode
  align?: 'start' | 'end'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className={`menu ${className}`.trim()} ref={rootRef} style={{ position: 'relative', display: 'inline-block' }}>
      {trigger({ onClick: () => setOpen((v) => !v), open })}
      {open && (
        <div
          role="menu"
          className="menu-popover"
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            [align === 'end' ? 'right' : 'left']: 0,
            zIndex: 60,
          }}
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      )}
    </div>
  )
}