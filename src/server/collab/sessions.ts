import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { CollabSession, rejectUpgrade, sha256Hex } from './sessionObject'

/** The live session objects of one server process. */
export class SessionManager {
  private sessions = new Map<string, CollabSession>()

  /** Return the existing session for this id, if any. Does not create one. */
  get(id: string): CollabSession | undefined {
    return this.sessions.get(id)
  }

  /** Create (or return) the session for this id. Only the create route uses this. */
  ensure(id: string): CollabSession {
    let session = this.sessions.get(id)
    if (!session) {
      session = new CollabSession(() => this.sessions.delete(id))
      this.sessions.set(id, session)
    }
    return session
  }

  /** Route a WebSocket upgrade for /api/sessions/:token/socket. */
  async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const match = url.pathname.match(/^\/api\/sessions\/([^/]+)\/socket$/)
    if (!match) return rejectUpgrade(socket, 404, 'Not found.')
    const origin = req.headers.origin
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) {
          return rejectUpgrade(socket, 403, 'Cross-origin request refused.')
        }
      } catch {
        return rejectUpgrade(socket, 403, 'Cross-origin request refused.')
      }
    }
    const id = await sha256Hex(decodeURIComponent(match[1]))
    const session = this.get(id)
    if (!session) return rejectUpgrade(socket, 404, 'Not found.')
    await session.upgrade(req, socket, head)
  }

  dispose(): void {
    for (const session of this.sessions.values()) session.dispose()
    this.sessions.clear()
  }
}
