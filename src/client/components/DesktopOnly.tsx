import { Icon } from './Icon'

export function DesktopOnly() {
  return (
    <div className="boot desktop-only">
      <div className="desktop-only-card">
        <div className="desktop-only-icon">
          <Icon name="lock" size={40} />
        </div>
        <h1>Desktop only</h1>
        <p className="muted">
          Inkflow is built for desktop browsers. Open it on a laptop or desktop computer to draw.
        </p>
      </div>
    </div>
  )
}