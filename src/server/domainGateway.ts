import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { WebSocket, WebSocketServer } from "ws";
import { hostnameFromHost, isAllowedHostname, isOriginAllowed } from "./domains";

export type DomainGatewayOptions = {
  host?: string;
  port: number;
  targetHost?: string;
  targetPort: number;
  domains: string[];
  /** Path or PEM text for the TLS certificate. Both cert and key enable HTTPS. */
  cert?: string;
  /** Path or PEM text for the TLS private key. */
  key?: string;
};

export type DomainGatewayServer = http.Server | https.Server;

function readPem(value?: string): string | Buffer | undefined {
  if (!value) return undefined;
  return value.includes("-----BEGIN") ? value : fs.readFileSync(value);
}

function refuse(socket: { write: (chunk: string) => unknown; destroy: () => void }, status: number, message: string): void {
  const reason = status === 403 ? "Forbidden" : status === 404 ? "Not Found" : "Bad Gateway";
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`);
  socket.destroy();
}

/**
 * Small reverse proxy for branded local domains. It accepts only loopback and
 * configured domains, preserves the original Host header, and forwards HTTP
 * requests and WebSocket traffic to the local Inkflow server on targetPort.
 */
export function createDomainGateway(options: DomainGatewayOptions): DomainGatewayServer {
  const targetHost = options.targetHost ?? "127.0.0.1";
  const upstreamRequest = (req: http.IncomingMessage): http.ClientRequest => {
    const headers: http.OutgoingHttpHeaders = { ...req.headers };
    if (req.headers.host) headers.host = req.headers.host;
    return http.request({
      host: targetHost,
      port: options.targetPort,
      method: req.method,
      path: req.url,
      headers,
      agent: false,
    });
  };

  const handle = (req: http.IncomingMessage, res: http.ServerResponse): void => {
    const hostname = hostnameFromHost(req.headers.host);
    if (!hostname || !isAllowedHostname(hostname, options.domains)) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain");
      res.end("Unknown local domain.");
      return;
    }
    if (!isOriginAllowed(req.headers.origin, req.headers.host, options.domains)) {
      res.statusCode = 403;
      res.setHeader("Content-Type", "text/plain");
      res.end("Cross-origin request refused.");
      return;
    }
    const proxy = upstreamRequest(req);
    proxy.on("response", (upstream) => {
      res.writeHead(upstream.statusCode ?? 502, upstream.headers);
      upstream.pipe(res);
    });
    proxy.on("error", () => {
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader("Content-Type", "text/plain");
      }
      res.end("Inkflow is not reachable.");
    });
    res.on("close", () => proxy.destroy());
    req.pipe(proxy);
  };

  const server: DomainGatewayServer =
    options.cert && options.key
      ? https.createServer({ cert: readPem(options.cert), key: readPem(options.key) }, handle)
      : http.createServer(handle);

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket: { write: (chunk: string) => unknown; destroy: () => void }, head) => {
    const hostname = hostnameFromHost(req.headers.host);
    const allowed =
      !!hostname &&
      isAllowedHostname(hostname, options.domains) &&
      isOriginAllowed(req.headers.origin, req.headers.host, options.domains);
    if (!allowed) {
      refuse(socket, 403, "Cross-origin request refused.");
      return;
    }
    // Terminate the browser socket with `ws`, then open a matching upstream
    // socket. Bun and Node flush WebSocket handshakes reliably through `ws`.
    wss.handleUpgrade(req as http.IncomingMessage, socket as never, head as Buffer, (client) => {
      const headers: Record<string, string> = {};
      if (req.headers.host) headers.host = req.headers.host;
      if (req.headers.origin) headers.origin = req.headers.origin;
      const upstream = new WebSocket(`ws://${targetHost}:${options.targetPort}${req.url ?? "/"}`, {
        headers,
        perMessageDeflate: false,
      });
      const queued: Array<{ data: WebSocket.RawData; binary: boolean }> = [];
      client.on("message", (data, isBinary) => {
        if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary: isBinary });
        else if (upstream.readyState === WebSocket.CONNECTING) queued.push({ data, binary: isBinary });
      });
      upstream.on("open", () => {
        for (const item of queued.splice(0)) upstream.send(item.data, { binary: item.binary });
      });
      upstream.on("message", (data, isBinary) => {
        if (client.readyState === WebSocket.OPEN) client.send(data, { binary: isBinary });
      });
      client.on("close", (code, reason) => {
        if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
          try {
            upstream.close(code === 1005 ? 1000 : code, reason.toString());
          } catch {
            upstream.terminate();
          }
        }
      });
      upstream.on("close", (code, reason) => {
        if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
          try {
            client.close(code === 1005 ? 1000 : code, reason.toString());
          } catch {
            client.terminate();
          }
        }
      });
      client.on("error", () => upstream.terminate());
      upstream.on("error", () => {
        try {
          client.close(1011, "Inkflow is not reachable.");
        } catch {
          client.terminate();
        }
      });
    });
  });

  server.on("close", () => wss.close());
  return server;
}
