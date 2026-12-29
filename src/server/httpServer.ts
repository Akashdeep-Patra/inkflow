import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import type { Duplex } from "node:stream";
import { embeddedAsset } from "./embedded";
import { isHostHeaderAllowed, isOriginAllowed } from "./domains";

export type HttpServerOptions = {
  port: number;
  host?: string;
  allowedHost?: string;
  allowedDomains?: string[];
  allowedOrigins?: string[];
  /** Extra hostnames that are allowed while a share tunnel is active. */
  extraAllowedHostnames?: () => string[];
  /** True when the request Host belongs to the public tunnel. */
  isTunnelHost?: (host: string | undefined) => boolean;
  token?: string;
  staticDir?: string;
  onHealth?: () => unknown;
  onMcp?: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> | void;
  onApi?: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> | void;
  onFallback?: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> | void;
  onUpgrade?: (req: http.IncomingMessage, socket: Duplex, head: Buffer) => Promise<void> | void;
};

export function createHttpServer(options: HttpServerOptions): http.Server {
  const host = options.host ?? "127.0.0.1";
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    // Security checks. Loopback bind is required by contract; these checks
    // reject DNS rebinding and unauthenticated access.
    const checkHost = !!options.allowedHost || (options.allowedDomains?.length ?? 0) > 0;
    if (
      checkHost &&
      req.headers.host &&
      !isHostHeaderAllowed(
        req.headers.host,
        options.allowedDomains ?? [],
        options.allowedHost,
        options.extraAllowedHostnames?.() ?? [],
      )
    ) {
      res.statusCode = 403;
      res.end("Forbidden");
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      const exactAllowed = options.allowedOrigins?.includes(origin) ?? false;
      const domainsAllowed = (options.allowedDomains?.length ?? 0) > 0 && isOriginAllowed(origin, req.headers.host, options.allowedDomains ?? []);
      if ((options.allowedOrigins || (options.allowedDomains?.length ?? 0) > 0) && !exactAllowed && !domainsAllowed) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
      }
    }
    const url = req.url ?? "/";
    if (url === "/health" || url.startsWith("/health?")) {
      if (options.token) {
        const auth = req.headers.authorization;
        if (!auth || !auth.startsWith("Bearer ") || auth.slice(7) !== options.token) {
          res.statusCode = 401;
          res.setHeader("WWW-Authenticate", 'Bearer');
          res.end("Unauthorized");
          return;
        }
      }
      const body = JSON.stringify(options.onHealth ? options.onHealth() : { ok: true });
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.end(body);
      return;
    }
    if (url === "/mcp" || url.startsWith("/mcp?")) {
      if (options.isTunnelHost?.(req.headers.host)) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
      }
      if (options.token) {
        const auth = req.headers.authorization;
        if (!auth || !auth.startsWith("Bearer ") || auth.slice(7) !== options.token) {
          res.statusCode = 401;
          res.setHeader("WWW-Authenticate", 'Bearer');
          res.end("Unauthorized");
          return;
        }
      }
      if (options.onMcp) {
        await options.onMcp(req, res);
        return;
      }
      res.statusCode = 503;
      res.end("MCP not configured");
      return;
    }
    if (url === "/api" || url.startsWith("/api/") || url.startsWith("/api?")) {
      if (options.onApi) {
        await options.onApi(req, res);
        return;
      }
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain");
      res.end("Not found");
      return;
    }
    if (options.staticDir) {
      const served = await serveStatic(req, res, options.staticDir);
      if (served) return;
    }
    if (options.onFallback) {
      await options.onFallback(req, res);
      return;
    }
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain");
    res.end("Not found");
  });
  if (options.onUpgrade) {
    server.on("upgrade", (req, socket, head) => {
      void options.onUpgrade?.(req, socket, head);
    });
  }
  server.listen(options.port, host);
  return server;
}

async function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, root: string): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost");
  let pathname = url.pathname;
  if (pathname === "/") {
    pathname = "/index.html";
  }
  if (pathname.endsWith("/")) {
    pathname = `${pathname}index.html`;
  }
  const filePath = path.normalize(path.join(root, "." + pathname));
  if (!filePath.startsWith(root + path.sep) && filePath !== root) {
    res.statusCode = 403;
    res.end("Forbidden");
    return true;
  }
  const embedded = embeddedAsset(pathname);
  if (embedded && typeof Bun !== "undefined") {
    const blob = Bun.file(embedded);
    if (await blob.exists()) {
      res.statusCode = 200;
      res.setHeader("Content-Type", blob.type || "application/octet-stream");
      res.end(Buffer.from(await blob.arrayBuffer()));
      return true;
    }
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = ext === ".html" ? "text/html" : ext === ".js" ? "text/javascript" : ext === ".css" ? "text/css" : ext === ".json" ? "application/json" : ext === ".png" ? "image/png" : ext === ".svg" ? "image/svg+xml" : ext === ".ico" ? "image/x-icon" : "application/octet-stream";
  res.statusCode = 200;
  res.setHeader("Content-Type", contentType);
  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
  res.on("close", () => {
    stream.destroy();
  });
  return true;
}

export async function closeServer(server: http.Server): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
