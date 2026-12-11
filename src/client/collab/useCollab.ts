import { useCallback, useEffect, useRef, useState } from 'react'
import type { SceneContent, SceneElement } from '../../shared/types'
import {
  connectCollab,
  type CollabCursor,
  type CollabHandle,
  type CollabPeerView,
  type CollabSessionInfo,
  type CollabStatus,
} from './collab'
import { diffElements, type CollabOp } from './ops'
import type { KeyPairJwk } from './keys'

export type LiveStatus = CollabStatus | 'idle'

export type CollabState = {
  status: LiveStatus
  note: string
  peers: CollabPeerView[]
  cursors: CollabCursor[]
  session: CollabSessionInfo | null
  token: string | null
}

const EMPTY: CollabState = {
  status: 'idle',
  note: '',
  peers: [],
  cursors: [],
  session: null,
  token: null,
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
  const optionsRef = useRef(options)
  optionsRef.current = options

  const stop = useCallback(() => {
    handleRef.current?.close()
    handleRef.current = null
    shadowRef.current = []
  }, [])

  const start = useCallback(
    (token: string, keyPair?: KeyPairJwk) => {
      stop()
      shadowRef.current = optionsRef.current.getElements()
      setState({ ...EMPTY, status: 'connecting', token })
      handleRef.current = connectCollab({
        token,
        name: optionsRef.current.name,
        keyPair,
        getContent: () => optionsRef.current.getContent(),
        onRemoteOps: (ops) => {
          const next = optionsRef.current.onRemoteOps(ops)
          shadowRef.current = next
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
        onSession: (session) => setState((prev) => ({ ...prev, session, token })),
        onEnd: (reason) => {
          shadowRef.current = []
          optionsRef.current.onEnd(reason)
        },
      })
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

  const setCursor = useCallback((x: number, y: number) => {
    handleRef.current?.setCursor(x, y)
  }, [])

  const end = useCallback(async () => {
    await handleRef.current?.end()
    handleRef.current = null
  }, [])

  useEffect(() => stop, [stop])

  return { ...state, start, notify, setCursor, end, stop }
}
