import { useCallback, useEffect, useRef, useState } from 'react'
import type { SceneContent, SceneElement } from '../../shared/types'
import {
  connectCollab,
  type CollabRole,
  type CollabCursor,
  type CollabHandle,
  type CollabPeerView,
  type CollabSessionInfo,
  type CollabStatus,
} from './collab'
import { diffElements, type CollabOp } from './ops'
import { claimFor } from './session'
import type { KeyPairJwk } from './keys'

export type LiveStatus = CollabStatus | 'idle'

export type CollabState = {
  status: LiveStatus
  note: string
  peers: CollabPeerView[]
  cursors: CollabCursor[]
  session: CollabSessionInfo | null
  token: string | null
  hostAway: boolean
}

const EMPTY: CollabState = {
  status: 'idle',
  note: '',
  peers: [],
  cursors: [],
  session: null,
  token: null,
  hostAway: false,
}

/**
 * Glue between the editor and one live session. The editor keeps its own
 * state; this hook only moves changes in and out and never writes storage.
 */
export function useCollab(options: {
  name: string
  getElements: () => SceneElement[]
  getContent: () => SceneContent
  onRemoteOps: (ops: CollabOp[]) => SceneElement[]
  onSnapshot: (content: SceneContent) => void
  onEnd: (reason: string) => void
}) {
  const [state, setState] = useState<CollabState>(EMPTY)
  const handleRef = useRef<CollabHandle | null>(null)
  const shadowRef = useRef<SceneElement[]>([])
  const roleRef = useRef<CollabRole>('leaf')
  const optionsRef = useRef(options)
  optionsRef.current = options

  const stop = useCallback(() => {
    handleRef.current?.close()
    handleRef.current = null
    shadowRef.current = []
  }, [])

  const start = useCallback(
    (token: string, keyPair?: KeyPairJwk, seat?: string) => {
      stop()
      shadowRef.current = optionsRef.current.getElements()
      setState({ ...EMPTY, status: 'connecting', token })
      const handle = connectCollab({
        token,
        name: optionsRef.current.name,
        keyPair,
        seat,
        claimId: seat ? claimFor(seat) : undefined,
        getContent: () => optionsRef.current.getContent(),
        onRemoteOps: (ops) => {
          const next = optionsRef.current.onRemoteOps(ops)
          // On the host these are guest intents: the host must still apply
          // them to its own state AND broadcast the result, so the shadow
          // stays behind and the diff sends it out. On a guest the change
          // came from the host, so it moves the shadow forward.
          if (roleRef.current !== 'host') shadowRef.current = next
        },
        onSnapshot: (content) => {
          optionsRef.current.onSnapshot(content)
          shadowRef.current = content.elements
        },
        onPeers: (peers) => setState((prev) => ({ ...prev, peers })),
        onCursors: (cursors) => setState((prev) => ({ ...prev, cursors })),
        onStatus: (status, note) =>
          setState((prev) => {
            // Keep cursor positions out of a finished session.
            const cursors = status === 'ended' || status === 'failed' ? [] : prev.cursors
            return { ...prev, status, note: note ?? '', cursors }
          }),
        onSession: (session) => {
          roleRef.current = session.role
          setState((prev) => ({ ...prev, session, token }))
        },
        onHostAway: (away) => setState((prev) => ({ ...prev, hostAway: away })),
        onEnd: (reason) => {
          shadowRef.current = []
          optionsRef.current.onEnd(reason)
        },
      })
      handleRef.current = handle
      ;(globalThis as { __collab?: CollabHandle }).__collab = handle
    },
    [stop],
  )

  /** Send what the local editor changed since the last known state. */
  const notify = useCallback((elements: SceneElement[]) => {
    const handle = handleRef.current
    if (!handle) return
    const ops = diffElements(shadowRef.current, elements)
    if (!ops.length) {
      shadowRef.current = elements
      return
    }
    shadowRef.current = elements
    handle.sendLocalOps(ops)
  }, [])

  const setCursor = useCallback((x: number, y: number, tool?: string) => {
    handleRef.current?.setCursor(x, y, tool)
  }, [])

  /** Take the host seat while the host is away. */
  const takeHost = useCallback(async () => {
    await handleRef.current?.takeHost()
  }, [])

  const end = useCallback(async () => {
    await handleRef.current?.end()
    handleRef.current = null
    shadowRef.current = []
    // Go back to "no session". Without this the presence bar and the share
    // dialog keep the old session on screen after the host ends it.
    setState(EMPTY)
  }, [])

  useEffect(() => stop, [stop])

  return { ...state, start, notify, setCursor, takeHost, end, stop }
}
