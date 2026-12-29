import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { randomUUID } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";

export type AgentView = "dashboard" | "editor" | "other";

export type AgentClientInfo = {
  view: AgentView;
  sceneId: string | null;
};

export type AgentStatus = {
  connected: boolean;
  clientCount: number;
  editorOpen: boolean;
  clients: Array<{ id: string; view: AgentView; sceneId: string | null }>;
};

export type BridgeRequestOptions = {
  target?: "any" | "editor";
  sceneId?: string;
  timeoutMs?: number;
};

type BridgeClient = {
  id: string;
  ws: WebSocket;
  view: AgentView;
  sceneId: string | null;
  lastSeen: number;
};

type Pending = {
  clientId: string;
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type ClientMessage =
  | { type: "hello"; view?: AgentView; sceneId?: string | null }
  | { type: "view"; view?: AgentView; sceneId?: string | null }
  | { type: "response"; id?: string; ok?: boolean; data?: unknown; error?: string }
  | { type: "ping" };

const DEFAULT_PATH = "/api/agent";
const DEFAULT_TIMEOUT_MS = 30_000;

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  const reason = status === 403 ? "Forbidden" : status === 404 ? "Not Found" : "Bad Request";
  socket.write(
    `HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`,
  );
  socket.destroy();
}

function isLoopbackHostname(hostname: string): boolean {
  const name = hostname.toLowerCase();
  return name === "localhost" || name === "127.0.0.1" || name === "[::1]" || name === "::1";
}

/**
 * The server side of the agent bridge. Browser tabs connect over a loopback
 * WebSocket and answer tool requests from MCP with the app's own API. Nothing
 * runs until a tab is open, so the real IndexedDB data is the source of truth.
 */
export class AgentBridge {
  private wss: WebSocketServer;
  private clients = new Map<string, BridgeClient>();
  private pending = new Map<string, Pending>();
  private counter = 0;
  private activity = 0;
  private readonly path: string;
  private readonly timeoutMs: number;
  private readonly allowedHost?: string;
  private closed = false;

  constructor(options: { path?: string; timeoutMs?: number; allowedHost?: string } = {}) {
    this.path = options.path ?? DEFAULT_PATH;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.allowedHost = options.allowedHost;
    this.wss = new WebSocketServer({ noServer: true });
  }

  /** Handle an HTTP upgrade if it targets the bridge path. Returns true when handled. */
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== this.path) return false;

    const origin = req.headers.origin;
    if (origin) {
      try {
        const parsed = new URL(origin);
        const sameHost = parsed.host === req.headers.host;
        if (!sameHost && !isLoopbackHostname(parsed.hostname)) {
          rejectUpgrade(socket, 403, "Cross-origin request refused.");
          return true;
        }
      } catch {
        rejectUpgrade(socket, 403, "Cross-origin request refused.");
        return true;
      }
    }

    if (this.allowedHost && req.headers.host && req.headers.host !== this.allowedHost) {
      rejectUpgrade(socket, 403, "Forbidden host.");
      return true;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws));
    return true;
  }

  private onConnection(ws: WebSocket): void {
    const id = randomUUID();
    const client: BridgeClient = {
      id,
      ws,
      view: "other",
      sceneId: null,
      lastSeen: ++this.activity,
    };
    this.clients.set(id, client);
    ws.on("message", (raw) => this.onMessage(client, raw.toString()));
    ws.on("close", () => this.onClose(client));
    ws.on("error", () => this.onClose(client));
    ws.send(JSON.stringify({ type: "hello", ok: true, id }));
  }

  private onMessage(client: BridgeClient, raw: string): void {
    client.lastSeen = ++this.activity;
    let message: ClientMessage;
    try {
      message = JSON.parse(raw) as ClientMessage;
    } catch {
      return;
    }
    if (!message || typeof message !== "object") return;

    if (message.type === "hello" || message.type === "view") {
      if (message.view === "editor" || message.view === "dashboard" || message.view === "other") {
        client.view = message.view;
      }
      if (message.sceneId === null || typeof message.sceneId === "string") {
        client.sceneId = message.sceneId;
      }
      return;
    }
    if (message.type === "response" && typeof message.id === "string") {
      const entry = this.pending.get(message.id);
      if (!entry || entry.clientId !== client.id) return;
      clearTimeout(entry.timer);
      this.pending.delete(message.id);
      if (message.ok) entry.resolve(message.data ?? null);
      else entry.reject(new Error(message.error || "Inkflow could not finish that action."));
      return;
    }
    if (message.type === "ping") {
      if (client.ws.readyState === WebSocket.OPEN) client.ws.send(JSON.stringify({ type: "pong" }));
    }
  }

  private onClose(client: BridgeClient): void {
    if (!this.clients.has(client.id)) return;
    this.clients.delete(client.id);
    for (const [id, entry] of this.pending) {
      if (entry.clientId !== client.id) continue;
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(new Error("The Inkflow browser tab closed before it answered."));
    }
  }

  status(): AgentStatus {
    const clients = [...this.clients.values()].map((client) => ({
      id: client.id,
      view: client.view,
      sceneId: client.sceneId,
    }));
    return {
      connected: clients.length > 0,
      clientCount: clients.length,
      editorOpen: clients.some((client) => client.view === "editor"),
      clients,
    };
  }

  private pickClient(options: { target: "any" | "editor"; sceneId?: string }): BridgeClient | undefined {
    const open = [...this.clients.values()]
      .filter((client) => client.ws.readyState === WebSocket.OPEN)
      .sort((a, b) => b.lastSeen - a.lastSeen);
    if (!open.length) return undefined;

    if (options.sceneId) {
      const matching = open.find((client) => client.view === "editor" && client.sceneId === options.sceneId);
      if (matching) return matching;
    }
    if (options.target === "editor") {
      return open.find((client) => client.view === "editor");
    }
    return open[0];
  }

  /** Send one command to a browser tab and wait for its answer. */
  request(command: string, args: Record<string, unknown> = {}, options: BridgeRequestOptions = {}): Promise<unknown> {
    if (this.closed) {
      return Promise.reject(new Error("The Inkflow bridge is closed."));
    }
    const target = options.target ?? "any";
    const sceneId = options.sceneId ?? (typeof args.sceneId === "string" ? args.sceneId : undefined);
    const client = this.pickClient({ target, sceneId });
    if (!client) {
      return Promise.reject(
        new Error(
          target === "editor"
            ? "Open the scene in the Inkflow editor in a browser tab first."
            : "Open Inkflow in a browser tab first.",
        ),
      );
    }
    const id = `req-${++this.counter}-${randomUUID()}`;
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Inkflow did not answer "${command}" in time.`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { clientId: client.id, resolve, reject, timer });
      client.lastSeen = ++this.activity;
      try {
        client.ws.send(JSON.stringify({ type: "request", id, command, args }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(new Error("The Inkflow server stopped before the browser answered."));
    }
    for (const client of this.clients.values()) {
      try {
        client.ws.close(1001, "Server stopping");
      } catch {
        /* already closed */
      }
    }
    this.clients.clear();
    this.wss.close();
  }
}
