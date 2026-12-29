export * from "./types";
export * from "./commandRegistry";
export * from "./sceneStore";
export * from "./sceneCommands";
export * from "./extendedCommands";
export * from "./httpServer";
export * from "./mcpAdapter";
export * from "./instance";
export * from "./agentBridge";
export * from "./browserCommands";
export * from "./domains";
export * from "./domainGateway";
export * from "./tunnel";
export * from "./tunnelRoutes";

import type { SceneStore } from "./types";
import { CommandRegistry } from "./commandRegistry";
import { FileSceneStore } from "./fileSceneStore";
import os from "node:os";
import path from "node:path";
import { registerBrowserCommands } from "./browserCommands";
import { AgentBridge } from "./agentBridge";
import { z } from "zod";
import { createHttpServer, closeServer } from "./httpServer";
import { createMcpServer } from "./mcpAdapter";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { writeInstanceFile } from "./instance";
import { getVersion } from "./version";
import { createApp } from "./app";
import { SessionManager } from "./collab/sessions";
import { forwardToHandler, loadPageHandler, type FetchHandler } from "./handlerForward";
import { randomBytes } from "node:crypto";
import { parseDomains } from "./domains";
import { createDomainGateway, type DomainGatewayServer } from "./domainGateway";
import { TunnelManager } from "./tunnel";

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
  domains?: string[];
  domainPort?: number;
  domainHost?: string;
  domainCert?: string;
  domainKey?: string;
  tunnelProvider?: string;
  onIdle?: () => void | Promise<void>;
};

export function bootstrapServer(options: BootstrapOptions) {
  const registry = options.registry ?? new CommandRegistry();
  const dataRoot = process.env.INKFLOW_DATA_DIR ?? path.join(os.tmpdir(), "inkflow");
  const store = options.store ?? new FileSceneStore({ root: dataRoot });
  const domains = parseDomains(options.domains ?? process.env.INKFLOW_DOMAINS);
  const version = options.version ?? getVersion();
  const token = options.token ?? randomToken();
  let boundPort = options.port;
  const sessions = new SessionManager(domains);
  const tunnel = new TunnelManager({
    provider: options.tunnelProvider ?? process.env.INKFLOW_TUNNEL_PROVIDER,
    port: options.port,
    getPort: () => boundPort,
    host: options.host ?? "127.0.0.1",
    targetHost: loopbackTargetHost(options.host),
    env: process.env,
    keepAlive: () => sessions.hasActiveSharingHost(),
  });
  // The MCP browser bridge is local only. Guests on a tunnel must not become
  // MCP clients or receive tool calls.
  const bridge = new AgentBridge({ allowedDomains: domains });
  if (!options.registry) {
    registerBrowserCommands(registry, bridge, tunnel);
    registry.register({
      name: "version",
      meta: { title: "Version", description: "Get the inkflow version." },
      inputSchema: z.object({}),
      handler: async () => ({ ok: true, data: { version } }),
    });
  }

  const api = createApp(sessions, domains, tunnel);
  let pageHandler: Promise<FetchHandler | null> | null = null;
  const loadPages = (): Promise<FetchHandler | null> => {
    pageHandler ??= options.appDir ? loadPageHandler(options.appDir) : Promise.resolve(null);
    return pageHandler;
  };

  const httpServer = createHttpServer({
    port: options.port,
    host: options.host ?? "127.0.0.1",
    staticDir: options.staticDir,
    allowedDomains: domains,
    extraAllowedHostnames: () => tunnel.allowedHostnames(),
    isTunnelHost: (host) => tunnel.isTunnelHost(host),
    token,
    onHealth: () => ({ ok: true, service: "inkflow", port: options.port, version, domains }),
    onApi: async (req, res) => {
      await forwardToHandler(req, res, api);
    },
    onUpgrade: async (req, socket, head) => {
      if (bridge.handleUpgrade(req, socket, head)) return;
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

  httpServer.on("listening", () => {
    const address = httpServer.address();
    if (address && typeof address === "object") boundPort = address.port;
  });

  let gateway: DomainGatewayServer | null = null;
  if (options.domainPort && Number.isFinite(options.domainPort) && options.domainPort > 0) {
    gateway = createDomainGateway({
      host: options.domainHost ?? "127.0.0.1",
      port: options.domainPort,
      targetHost: loopbackTargetHost(options.host),
      targetPort: options.port,
      domains,
      cert: options.domainCert,
      key: options.domainKey,
    });
    gateway.on("error", (error: Error & { code?: string }) => {
      console.error(`Inkflow domain gateway error: ${error.message}`);
    });
    gateway.listen(options.domainPort, options.domainHost ?? "127.0.0.1");
  }

  const idleTimeoutMs = resolveIdleTimeout(options.idleTimeout);
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const defaultOnIdle = async () => {
    // Keep the server child alive while a share tunnel is active, or the
    // public URL would die with the idle exit.
    if (tunnel.isRunning()) {
      armIdle();
      return;
    }
    await tunnel.stop();
    bridge.close();
    sessions.dispose();
    if (gateway) gateway.close();
    await closeServer(httpServer);
    process.exit(0);
  };
  const onIdle = options.onIdle ?? defaultOnIdle;
  function armIdle(): void {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      void onIdle();
    }, idleTimeoutMs);
  }
  httpServer.on("request", armIdle);
  httpServer.on("close", () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    if (gateway) gateway.close();
    bridge.close();
    void tunnel.stop();
  });
  armIdle();

  if (process.env.INKFLOW_NO_INSTANCE !== "1") {
    writeInstanceFile({ port: options.port, token, pid: process.pid, version });
  }

  return { registry, store, httpServer, sessions, bridge, domains, gateway, tunnel };
}

function loopbackTargetHost(host?: string): string {
  if (!host || host === "0.0.0.0" || host === "::" || host === "[::]") return "127.0.0.1";
  return host;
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
