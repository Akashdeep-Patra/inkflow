import { Icon } from './Icon'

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
