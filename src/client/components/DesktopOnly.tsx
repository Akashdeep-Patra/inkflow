import { Icon } from './Icon'

/** True for real phones and tablets. A narrow desktop window is still a desktop. */
export function isPhoneOrTablet() {
  if (typeof window === 'undefined') return false
  const ua = navigator.userAgent
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(ua)) return true
  // iPads send a Mac user agent but report touch points.
  return /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1 && Math.min(window.innerWidth, window.innerHeight) < 900
}

export function DesktopOnly() {
  return (
    <div className="grid h-full place-items-center bg-surface p-4">
      <div className="w-full max-w-sm rounded-[14px] border border-line bg-card p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 grid size-16 place-items-center rounded-full bg-accent-soft text-accent-strong">
          <Icon name="lock" size={40} />
        </div>
        <h1 className="text-xl font-semibold">Desktop only</h1>
        <p className="mt-2 text-sm text-muted">
          Inkflow is built for desktop browsers. Open it on a laptop or desktop computer to draw.
        </p>
      </div>
    </div>
  )
}
