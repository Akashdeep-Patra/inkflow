import { useEffect, useRef, useState } from 'react'

type Side = 'top' | 'right' | 'bottom' | 'left'

export function Tooltip({
  label,
  children,
  side = 'right',
  delay = 350,
}: {
  label: string
  children: React.ReactNode
  side?: Side
  delay?: number
}) {
  const [open, setOpen] = useState(false)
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

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])

  return (
    <span
      className="ui-tooltip-wrap"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {open && (
        <span className={`ui-tooltip ui-tooltip-${side}`} role="tooltip">
          {label}
        </span>
      )}
    </span>
  )
}