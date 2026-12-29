import { useEffect, useRef } from 'react'

export type AgentHandler = (args: Record<string, unknown>) => unknown | Promise<unknown>
export type AgentHandlers = Record<string, AgentHandler>

type ScopeEntry = {
  scope: 'shell' | 'editor'
  sceneId?: string
  getHandlers: () => AgentHandlers
}

let shellScope: ScopeEntry | null = null
let editorScope: ScopeEntry | null = null
let socket: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let reconnectDelay = 500
let opened = false

function currentView(): { view: string; sceneId: string | null } {
  if (editorScope?.sceneId) return { view: 'editor', sceneId: editorScope.sceneId }
  return { view: 'dashboard', sceneId: null }
}

function send(message: unknown): boolean {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false
  try {
    socket.send(JSON.stringify(message))
    return true
  } catch {
    return false
  }
}

function announceView(): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) return
  const state = currentView()
  send({ type: 'hello', view: state.view, sceneId: state.sceneId })
}

async function dispatch(command: string, args: Record<string, unknown>): Promise<unknown> {
  const editorHandlers = editorScope?.getHandlers() ?? {}
  const shellHandlers = shellScope?.getHandlers() ?? {}
  const requestedScene = typeof args.sceneId === 'string' ? args.sceneId : undefined
  const editorMatches = !requestedScene || editorScope?.sceneId === requestedScene

  if (editorScope && Object.prototype.hasOwnProperty.call(editorHandlers, command)) {
    if (editorMatches) return await editorHandlers[command]!(args)
    if (Object.prototype.hasOwnProperty.call(shellHandlers, command)) return await shellHandlers[command]!(args)
    throw new Error(
      `Scene ${requestedScene} is not open in the editor (current scene: ${editorScope.sceneId ?? 'none'}). Open it first with open_scene.`,
    )
  }
  if (Object.prototype.hasOwnProperty.call(shellHandlers, command)) {
    return await shellHandlers[command]!(args)
  }
  if (!editorScope) {
    throw new Error('Open a scene in the Inkflow editor first.')
  }
  throw new Error(`This Inkflow version does not support the command "${command}". Reload the app tab.`)
}

function handleMessage(raw: string): void {
  let message: Record<string, unknown>
  try {
    message = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return
  }
  if (!message || message.type !== 'request' || typeof message.id !== 'string' || typeof message.command !== 'string') {
    return
  }
  const args =
    message.args && typeof message.args === 'object' && !Array.isArray(message.args)
      ? (message.args as Record<string, unknown>)
      : {}
  const id = message.id
  void dispatch(message.command, args)
    .then(async (data) => {
      // Let React commit state updates from the command before the next tool
      // call can read the editor state. rAF runs after the commit and paint;
      // the timer fallback keeps hidden tabs responsive.
      await new Promise<void>((resolve) => {
        let done = false
        let frames = 0
        const finish = () => {
          if (done) return
          done = true
          resolve()
        }
        const tick = () => {
          frames += 1
          if (frames >= 2) finish()
          else if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick)
          else setTimeout(tick, 0)
        }
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick)
        else setTimeout(finish, 0)
        setTimeout(finish, 80)
      })
      send({ type: 'response', id, ok: true, data: data === undefined ? null : data })
    })
    .catch((error: unknown) => {
      send({
        type: 'response',
        id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      })
    })
}

/** Open the loopback bridge once per browser tab and keep it reconnecting. */
export function connectAgentBridge(): void {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return
  // Guest link pages never act as an MCP bridge; only the host app tab does.
  const pathname = window.location.pathname
  if (pathname.startsWith('/l/') || pathname.startsWith('/s/')) return
  if (opened) return
  opened = true
  const open = () => {
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    let next: WebSocket
    try {
      next = new WebSocket(`${protocol}//${window.location.host}/api/agent`)
    } catch {
      scheduleReconnect()
      return
    }
    socket = next
    next.onopen = () => {
      reconnectDelay = 500
      announceView()
    }
    next.onmessage = (event) => {
      if (typeof event.data === 'string') handleMessage(event.data)
    }
    next.onclose = () => {
      if (socket === next) socket = null
      scheduleReconnect()
    }
    next.onerror = () => {
      try {
        next.close()
      } catch {
        /* already closed */
      }
    }
  }
  const scheduleReconnect = () => {
    if (reconnectTimer) return
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      open()
    }, reconnectDelay)
    reconnectDelay = Math.min(reconnectDelay * 2, 5000)
  }
  open()
}

/** Register command handlers for the shell or the open editor scene. */
export function useAgentScope(
  scope: 'shell' | 'editor',
  handlers: AgentHandlers,
  sceneId?: string,
): void {
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  useEffect(() => {
    const entry: ScopeEntry = { scope, sceneId, getHandlers: () => handlersRef.current }
    if (scope === 'editor') editorScope = entry
    else shellScope = entry
    connectAgentBridge()
    announceView()
    return () => {
      if (scope === 'editor' && editorScope === entry) editorScope = null
      if (scope === 'shell' && shellScope === entry) shellScope = null
      announceView()
    }
  }, [scope, sceneId])
}
