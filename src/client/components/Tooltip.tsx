import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Side = 'top' | 'right' | 'bottom' | 'left'

export function Tooltip({
  label,
  children,
  side = 'right',
  delay = 300,
}: {
  label: string
  children: React.ReactNode
  side?: Side
  delay?: number
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const [actualSide, setActualSide] = useState<Side>(side)
  const triggerRef = useRef<HTMLSpanElement>(null)
  const tooltipRef = useRef<HTMLSpanElement>(null)
  const timer = useRef<number | null>(null)

  const show = () => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen(true), delay)
  }
  const hide = () => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
    setOpen(false)
  }

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const tooltip = tooltipRef.current
    const tw = tooltip?.offsetWidth ?? 0
    const th = tooltip?.offsetHeight ?? 0
    const gap = 6
    const vw = window.innerWidth
    const vh = window.innerHeight

    let s: Side = side
    // collision: flip if needed
    if (side === 'right' && rect.right + gap + tw > vw) s = 'left'
    if (side === 'left' && rect.left - gap - tw < 0) s = 'right'
    if (side === 'bottom' && rect.bottom + gap + th > vh) s = 'top'
    if (side === 'top' && rect.top - gap - th < 0) s = 'bottom'

    let top = 0
    let left = 0
    if (s === 'right') { top = rect.top + rect.height / 2 - th / 2; left = rect.right + gap }
    if (s === 'left') { top = rect.top + rect.height / 2 - th / 2; left = rect.left - gap - tw }
    if (s === 'bottom') { top = rect.bottom + gap; left = rect.left + rect.width / 2 - tw / 2 }
    if (s === 'top') { top = rect.top - gap - th; left = rect.left + rect.width / 2 - tw / 2 }

    // clamp
    top = Math.max(4, Math.min(vh - th - 4, top))
    left = Math.max(4, Math.min(vw - tw - 4, left))

    setActualSide(s)
    setPos({ top, left })
  }, [open, side])

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])

  return (
    <span ref={triggerRef} className="ui-tooltip-wrap" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {open && createPortal(
        <span ref={tooltipRef} className={`ui-tooltip ui-tooltip-${actualSide}`} role="tooltip" style={{ position: 'fixed', top: pos.top, left: pos.left }}>
          {label}
        </span>,
        document.body,
      )}
    </span>
  )
}