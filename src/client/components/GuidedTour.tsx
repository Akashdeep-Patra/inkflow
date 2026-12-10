import { useEffect, useState } from 'react'
import { Icon } from './Icon'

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
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault()
        if (isLast) onClose()
        else setIndex((i) => Math.min(steps.length - 1, i + 1))
      } else if (e.key === 'ArrowLeft') {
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
        <div className="tour-spotlight" style={spotlightStyle} aria-hidden="true" />
      )}
      <div
        className="tour-tooltip"
        role="dialog"
        aria-modal="true"
        aria-label={step.title}
        style={tooltipStyle}
      >
        <div className="tour-tooltip-head">
          <strong>{step.title}</strong>
          <button className="icon-button tiny" aria-label="Close tour" onClick={onClose}>
            <Icon name="x" size={14} />
          </button>
        </div>
        <p className="tour-tooltip-body">{step.body}</p>
        <div className="tour-tooltip-foot">
          <span className="muted tiny">
            {index + 1} / {steps.length}
          </span>
          <div className="modal-actions" style={{ marginTop: 0 }}>
            {index > 0 && (
              <button className="ghost tiny" onClick={() => setIndex((i) => i - 1)}>
                Back
              </button>
            )}
            <button className="ghost tiny" onClick={onClose}>
              Skip
            </button>
            <button className="primary tiny" onClick={next}>
              {isLast ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}