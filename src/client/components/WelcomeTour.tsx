import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogClose } from './ui/dialog'
import { Button } from './ui/button'
import { Icon } from './Icon'
import { useBooleanPreference } from '../lib/hooks'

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
    body: 'Data is saved in your browser. Use Create backup to save one ZIP file with all data. Use Restore backup to load a ZIP or a folder on another device. The app checks the file hashes before a restore.',
  },
  {
    title: 'Get started',
    body: 'Create your first scene from the dashboard. Use Cmd/Ctrl+K to open the command palette, and "?" for keyboard shortcuts.',
  },
]

export function WelcomeTour({ onFinish }: { onFinish?: () => void } = {}) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)
  const [welcomeTourSeen, setWelcomeTourSeen] = useBooleanPreference('welcomeTourSeen', false)

  useEffect(() => {
    if (!welcomeTourSeen) setOpen(true)
  }, [welcomeTourSeen])

  const close = () => {
    setWelcomeTourSeen(true)
    setOpen(false)
    onFinish?.()
  }

  const isLast = step === STEPS.length - 1

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) close() }}>
      <DialogContent aria-describedby="tour-desc">
          <DialogTitle className="m-0 mb-2">{STEPS[step].title}</DialogTitle>
          <DialogDescription id="tour-desc" className="text-muted text-xs">
            {STEPS[step].body}
          </DialogDescription>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16, alignItems: 'center' }}>
            <span className="text-muted text-xs">{step + 1} / {STEPS.length}</span>
            <div className="mt-[18px] flex justify-end gap-2" style={{ marginTop: 0 }}>
              {step > 0 && (
                <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>Back</Button>
              )}
              {!isLast ? (
                <Button onClick={() => setStep((s) => s + 1)}>Next</Button>
              ) : (
                <Button onClick={close}>Get started</Button>
              )}
            </div>
          </div>
          <DialogClose asChild>
            <Button variant="ghost" size="icon-lg" className="absolute top-2.5 right-2.5" aria-label="Close">
              <Icon name="x" />
            </Button>
          </DialogClose>
      </DialogContent>
    </Dialog>
  )
}