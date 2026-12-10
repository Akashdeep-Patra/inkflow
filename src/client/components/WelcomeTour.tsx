import { useEffect, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Icon } from './Icon'

const STEPS = [
  {
    title: 'Welcome to Inkflow',
    body: 'Inkflow is a local-first whiteboard. Your drawings stay on this device. There is no account and no server.',
  },
  {
    title: 'How it works',
    body: 'Create scenes, draw with shapes and text, and organize them in collections. Everything saves automatically as you work.',
  },
  {
    title: 'Where your data lives',
    body: 'By default data is saved in the browser. In Settings you can choose a folder on disk; Inkflow then reads and writes an "inkflow" folder there. Each folder has a signed manifest so corrupted or foreign folders are rejected.',
  },
  {
    title: 'Get started',
    body: 'Create your first scene from the dashboard. Use Cmd/Ctrl+K to open the command palette, and "?" for keyboard shortcuts.',
  },
]

export function WelcomeTour({ onFinish }: { onFinish?: () => void } = {}) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)

  useEffect(() => {
    const seen = localStorage.getItem('inkflow.tourSeen')
    if (!seen) setOpen(true)
  }, [])

  const close = () => {
    localStorage.setItem('inkflow.tourSeen', '1')
    setOpen(false)
    onFinish?.()
  }

  const isLast = step === STEPS.length - 1

  return (
    <Dialog.Root open={open} onOpenChange={(v) => { if (!v) close() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop" />
        <Dialog.Content className="modal welcome-modal" aria-describedby="tour-desc">
          <Dialog.Title className="modal-title">{STEPS[step].title}</Dialog.Title>
          <Dialog.Description id="tour-desc" className="muted small">
            {STEPS[step].body}
          </Dialog.Description>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16, alignItems: 'center' }}>
            <span className="muted small">{step + 1} / {STEPS.length}</span>
            <div className="modal-actions" style={{ marginTop: 0 }}>
              {step > 0 && (
                <button className="ghost" onClick={() => setStep((s) => s - 1)}>Back</button>
              )}
              {!isLast ? (
                <button className="primary" onClick={() => setStep((s) => s + 1)}>Next</button>
              ) : (
                <button className="primary" onClick={close}>Get started</button>
              )}
            </div>
          </div>
          <Dialog.Close asChild>
            <button className="icon-button" style={{ position: 'absolute', top: 10, right: 10 }} aria-label="Close">
              <Icon name="x" />
            </button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}