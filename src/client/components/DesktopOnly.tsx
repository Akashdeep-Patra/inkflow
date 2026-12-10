import { Icon } from './Icon'

export function DesktopOnly() {
  return (
    <div className="boot" style={{ flexDirection: 'column', gap: 12, textAlign: 'center', padding: 24 }}>
      <Icon name="lock" size={40} />
      <h1 style={{ margin: 0 }}>Desktop only</h1>
      <p className="muted" style={{ maxWidth: 420 }}>
        Inkflow is designed for desktop browsers. Please open it on a laptop or desktop computer.
      </p>
    </div>
  )
}