export * from "./types";
export * from "./commandRegistry";
export * from "./sceneStore";
export * from "./sceneCommands";
export * from "./extendedCommands";
export * from "./httpServer";
export * from "./mcpAdapter";
export * from "./instance";

import type { SceneStore } from "./types";
import { CommandRegistry } from "./commandRegistry";
import { FileSceneStore } from "./fileSceneStore";
import os from "node:os";
import path from "node:path";
import { registerSceneCommands } from "./sceneCommands";
import { registerExtendedCommands } from "./extendedCommands";
import { createHttpServer, closeServer } from "./httpServer";
import { createMcpServer } from "./mcpAdapter";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { writeInstanceFile } from "./instance";
import { getVersion } from "./version";
import { createApp } from "./app";
import { SessionManager } from "./collab/sessions";
import { forwardToHandler, loadPageHandler, type FetchHandler } from "./handlerForward";
import { randomBytes } from "node:crypto";

export type BootstrapOptions = {
  port: number;
  host?: string;
  store?: SceneStore;
  registry?: CommandRegistry;
  staticDir?: string;
  appDir?: string;
  token?: string;
  version?: string;
  idleTimeout?: number;
  onIdle?: () => void | Promise<void>;
};

export function bootstrapServer(options: BootstrapOptions) {
  const registry = options.registry ?? new CommandRegistry();
  const dataRoot = process.env.INKFLOW_DATA_DIR ?? path.join(os.tmpdir(), "inkflow");
  const store = options.store ?? new FileSceneStore({ root: dataRoot });
  if (!options.registry) {
    const ctx = { now: () => Date.now(), emit: () => {} };
    registerSceneCommands(registry, store);
    registerExtendedCommands(registry, store, ctx);
  }

  const version = options.version ?? getVersion();
  const token = options.token ?? randomToken();
  const sessions = new SessionManager();
  const api = createApp(sessions);
  let pageHandler: Promise<FetchHandler | null> | null = null;
  const loadPages = (): Promise<FetchHandler | null> => {
    pageHandler ??= options.appDir ? loadPageHandler(options.appDir) : Promise.resolve(null);
    return pageHandler;
  };

  const httpServer = createHttpServer({
    port: options.port,
    host: options.host ?? "127.0.0.1",
    staticDir: options.staticDir,
    token,
    onHealth: () => ({ ok: true, service: "inkflow", port: options.port, version }),
    onApi: async (req, res) => {
      await forwardToHandler(req, res, api);
    },
    onUpgrade: async (req, socket, head) => {
      await sessions.upgrade(req, socket, head);
    },
    onFallback: options.appDir
      ? async (req, res) => {
          const pages = await loadPages();
          if (pages) {
            await forwardToHandler(req, res, pages);
            return;
          }
          res.statusCode = 404;
          res.setHeader("Content-Type", "text/plain");
          res.end("Not found");
        }
      : undefined,
    onMcp: async (req, res) => {
      const mcpServer = createMcpServer({ registry, store, version });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      try {
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res);
      } finally {
        res.on("close", () => {
          void transport.close();
          void mcpServer.close();
        });
      }
    },
  });

  const idleTimeoutMs = resolveIdleTimeout(options.idleTimeout);
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const onIdle = options.onIdle ?? (async () => {
    sessions.dispose();
    await closeServer(httpServer);
    process.exit(0);
  });
  const armIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      void onIdle();
    }, idleTimeoutMs);
  };
  httpServer.on("request", armIdle);
  httpServer.on("close", () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
  });
  armIdle();

  writeInstanceFile({ port: options.port, token, pid: process.pid, version });

  return { registry, store, httpServer, sessions };
}

function resolveIdleTimeout(explicit?: number): number {
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit > 0) return explicit;
  const fromEnv = Number(process.env.INKFLOW_IDLE_TIMEOUT);
  if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv;
  return 300000;
}

function randomToken(): string {
  return randomBytes(24).toString("base64");
}
