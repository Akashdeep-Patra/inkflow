import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react'

import { useSnackbarStore, type SnackbarKind } from '../store/snackbar'
import {
  Snackbar,
  SnackbarClose,
  SnackbarContent,
  SnackbarDescription,
  SnackbarIcon,
  SnackbarProvider,
  SnackbarTitle,
  SnackbarViewport as SnackbarViewportPrimitive,
} from './ui/snackbar'

/** One icon set for the whole app: Banner uses the same four marks. */
const KIND_ICON: Record<SnackbarKind, typeof CircleCheck> = {
  success: CircleCheck,
  error: CircleAlert,
  info: Info,
  warning: TriangleAlert,
}

/** Only the icon takes the status colour. The card stays on the paper surface. */
const KIND_TONE: Record<SnackbarKind, string> = {
  success: 'text-success',
  error: 'text-destructive',
  info: 'text-info',
  warning: 'text-warning',
}

/**
 * The app-wide snackbar surface. It lives once in the root route, so any
 * screen (dashboard, editor, dialogs) shows messages in the same place and
 * style. Messages come from the zustand snackbar store.
 */
export function SnackbarViewport() {
  const items = useSnackbarStore((state) => state.items)
  const dismiss = useSnackbarStore((state) => state.dismiss)

  return (
    <SnackbarProvider swipeDirection="down" duration={3200} label="Notification">
      {items.map((item) => {
        const Icon = KIND_ICON[item.kind]
        return (
          <Snackbar
            key={item.id}
            variant={item.kind === 'error' ? 'destructive' : 'default'}
            duration={item.duration}
            onOpenChange={(open) => {
              if (!open) dismiss(item.id)
            }}
          >
            <SnackbarIcon className={KIND_TONE[item.kind]}>
              <Icon strokeWidth={1.9} />
            </SnackbarIcon>
            <SnackbarContent>
              <SnackbarTitle>{item.title}</SnackbarTitle>
              {item.description ? <SnackbarDescription>{item.description}</SnackbarDescription> : null}
            </SnackbarContent>
            <SnackbarClose />
          </Snackbar>
        )
      })}
      <SnackbarViewportPrimitive label="Notification" hotkey={['F6']} />
    </SnackbarProvider>
  )
}
