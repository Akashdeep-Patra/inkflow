import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { activeIsWritable, isWritableElement } from '../lib/keyboard'

export type TourStep = {
  target: string
  title: string
  body: string
}

export function GuidedTour({
  open,
  onClose,
  steps,
}: {
  open: boolean
  onClose: () => void
  steps: TourStep[]
}) {
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)

  const step = steps[index]
  const isLast = index === steps.length - 1

  useEffect(() => {
    if (!open) return
    setIndex(0)
  }, [open])

  useEffect(() => {
    if (!open || !step) return
    const update = () => {
      const el = document.querySelector(step.target)
      if (el) setRect(el.getBoundingClientRect())
      else setRect(null)
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    const t = window.setInterval(update, 200)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      window.clearInterval(t)
    }
  }, [open, step])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (!isWritableElement(e.target) && !activeIsWritable() && (e.key === 'ArrowRight' || e.key === 'Enter')) {
        e.preventDefault()
        if (isLast) onClose()
        else setIndex((i) => Math.min(steps.length - 1, i + 1))
      } else if (!isWritableElement(e.target) && !activeIsWritable() && e.key === 'ArrowLeft') {
        e.preventDefault()
        setIndex((i) => Math.max(0, i - 1))
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, isLast, steps.length, onClose])

  if (!open || !step) return null

  const pad = 8
  const spotlightStyle = rect
    ? {
        top: rect.top - pad,
        left: rect.left - pad,
        width: rect.width + pad * 2,
        height: rect.height + pad * 2,
      }
    : null

  // Tooltip placement
  const tooltipStyle: React.CSSProperties = {}
  if (rect) {
    const spaceBelow = window.innerHeight - rect.bottom
    if (spaceBelow > 200) {
      tooltipStyle.top = rect.bottom + 16
    } else {
      tooltipStyle.top = Math.max(8, rect.top - 16 - 160)
    }
    tooltipStyle.left = Math.min(Math.max(8, rect.left), window.innerWidth - 340)
  } else {
    tooltipStyle.top = '50%'
    tooltipStyle.left = '50%'
    tooltipStyle.transform = 'translate(-50%, -50%)'
  }

  const next = () => {
    if (isLast) onClose()
    else setIndex((i) => i + 1)
  }

  return (
    <>
      {spotlightStyle && (
        <div className="pointer-events-none fixed z-[200] rounded-[10px] shadow-[0_0_0_9999px_rgba(15,23,42,0.55)] transition-[top,left,width,height] duration-200" style={spotlightStyle} aria-hidden="true" />
      )}
      <div
        className="fixed z-[201] w-80 rounded-[14px] border border-line bg-paper p-4 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.35)]"
        role="dialog"
        aria-modal="true"
        aria-label={step.title}
        style={tooltipStyle}
      >
        <div className="mb-2 flex items-center justify-between [&_strong]:text-[15px]">
          <strong>{step.title}</strong>
          <button className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-line text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" aria-label="Close tour" onClick={onClose}>
            <Icon name="x" size={14} />
          </button>
        </div>
        <p className="m-0 mb-3 text-[13px] leading-[1.5] text-muted">{step.body}</p>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted text-[11.5px]">
            {index + 1} / {steps.length}
          </span>
          <div className="mt-[18px] flex justify-end gap-2" style={{ marginTop: 0 }}>
            {index > 0 && (
              <button className="inline-flex h-6 shrink-0 items-center justify-center gap-1.5 rounded-md px-[7px] text-xs whitespace-nowrap text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={() => setIndex((i) => i - 1)}>
                Back
              </button>
            )}
            <button className="inline-flex h-6 shrink-0 items-center justify-center gap-1.5 rounded-md px-[7px] text-xs whitespace-nowrap text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={onClose}>
              Skip
            </button>
            <button className="inline-flex h-9 shrink-0 items-center justify-center gap-[7px] rounded-md bg-accent px-3.5 text-[13px] font-medium whitespace-nowrap text-white shadow-sm transition-colors hover:bg-accent-strong disabled:pointer-events-none disabled:opacity-50 text-[11.5px]" onClick={next}>
              {isLast ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}