import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'

import { useSnackbarStore, type SnackbarKind } from '../store/snackbar'
import {
  Snackbar,
  SnackbarClose,
  SnackbarDescription,
  SnackbarProvider,
  SnackbarTitle,
  SnackbarViewport as SnackbarViewportPrimitive,
} from './ui/snackbar'

const KIND_ICON: Record<SnackbarKind, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
  warning: AlertTriangle,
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
    <SnackbarProvider swipeDirection="down" duration={3200}>
      {items.map((item) => {
        const Icon = KIND_ICON[item.kind]
        return (
          <Snackbar
            key={item.id}
            variant={item.kind === 'success' ? 'success' : item.kind}
            duration={item.duration}
            onOpenChange={(open) => {
              if (!open) dismiss(item.id)
            }}
          >
            <Icon size={17} strokeWidth={1.9} className="mt-px shrink-0" aria-hidden />
            <div className="min-w-0 flex-1 pr-5">
              <SnackbarTitle>{item.title}</SnackbarTitle>
              {item.description ? <SnackbarDescription>{item.description}</SnackbarDescription> : null}
            </div>
            <SnackbarClose />
          </Snackbar>
        )
      })}
      <SnackbarViewportPrimitive />
    </SnackbarProvider>
  )
}
