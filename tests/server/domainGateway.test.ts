import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { closeServer } from "../../src/server/httpServer";
import { createDomainGateway, type DomainGatewayServer } from "../../src/server/domainGateway";

const servers: Array<http.Server | DomainGatewayServer> = [];
const sockets: WebSocket[] = [];

function listen(server: http.Server | DomainGatewayServer): Promise<number> {
  servers.push(server);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

function request(
  port: number,
  options: { method?: string; path?: string; headers?: http.OutgoingHttpHeaders; body?: string },
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: options.method ?? "GET",
        path: options.path ?? "/",
        headers: options.headers,
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

afterEach(async () => {
  for (const ws of sockets.splice(0)) {
    try {
      ws.close();
    } catch {
      /* already closed */
    }
  }
  for (const server of servers.splice(0).reverse()) {
    await closeServer(server as http.Server);
  }
});

async function startGateway(): Promise<{ gatewayPort: number; upstreamPort: number }> {
  const wss = new WebSocketServer({ noServer: true });
  const upstream = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          host: req.headers.host,
          origin: req.headers.origin,
          url: req.url,
          method: req.method,
          body: Buffer.concat(chunks).toString(),
        }),
      );
    });
  });
  upstream.on("upgrade", (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on("message", (raw) => {
        ws.send(JSON.stringify({ echo: raw.toString(), host: req.headers.host, origin: req.headers.origin }));
      });
    });
  });
  const upstreamPort = await listen(upstream);
  const gateway = createDomainGateway({
    host: "127.0.0.1",
    port: 0,
    targetHost: "127.0.0.1",
    targetPort: upstreamPort,
    domains: ["inkflow.com", "inkflow.app", "inflow.com", "inflow.app"],
  });
  const gatewayPort = await listen(gateway);
  return { gatewayPort, upstreamPort };
}

describe("domain gateway", () => {
  it("forwards requests for allowed domains and subdomains with the original Host", async () => {
    const { gatewayPort } = await startGateway();
    const response = await request(gatewayPort, {
      method: "POST",
      path: "/api/sessions?x=1",
      headers: {
        Host: "app.inkflow.app",
        Origin: "https://app.inkflow.app",
        "Content-Type": "text/plain",
      },
      body: "hello",
    });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({
      host: "app.inkflow.app",
      origin: "https://app.inkflow.app",
      url: "/api/sessions?x=1",
      method: "POST",
      body: "hello",
    });

    const nested = await request(gatewayPort, {
      path: "/",
      headers: { Host: "docs.api.inflow.com", Origin: "http://docs.api.inflow.com" },
    });
    expect(nested.status).toBe(200);
    expect(JSON.parse(nested.body).host).toBe("docs.api.inflow.com");
  });

  it("refuses unknown domains and cross-origin requests", async () => {
    const { gatewayPort } = await startGateway();
    const unknown = await request(gatewayPort, { path: "/", headers: { Host: "evil.example" } });
    expect(unknown.status).toBe(404);
    expect(unknown.body).toMatch(/Unknown local domain/);

    const lookalike = await request(gatewayPort, { path: "/", headers: { Host: "inkflow.com.evil.example" } });
    expect(lookalike.status).toBe(404);

    const crossOrigin = await request(gatewayPort, {
      path: "/",
      headers: { Host: "app.inkflow.com", Origin: "https://evil.example" },
    });
    expect(crossOrigin.status).toBe(403);
    expect(crossOrigin.body).toMatch(/Cross-origin/);
  });

  it("proxies WebSocket upgrades for allowed domains", async () => {
    const { gatewayPort } = await startGateway();
    const ws = new WebSocket(`ws://127.0.0.1:${gatewayPort}/api/agent`, {
      origin: "https://app.inkflow.com",
      headers: { host: "app.inkflow.com" },
    });
    sockets.push(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    const reply = await new Promise<string>((resolve) => {
      ws.on("message", (raw) => resolve(raw.toString()));
      ws.send("ping");
    });
    expect(JSON.parse(reply)).toEqual({ echo: "ping", host: "app.inkflow.com", origin: "https://app.inkflow.com" });
  });

  it("refuses WebSocket upgrades from a bad origin", async () => {
    const { gatewayPort } = await startGateway();
    const status = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${gatewayPort}/api/agent`, {
        origin: "https://evil.example",
        headers: { host: "app.inkflow.com" },
      });
      ws.on("unexpected-response", (_req, res) => {
        resolve(res.statusCode ?? 0);
        ws.terminate();
      });
      ws.on("open", () => reject(new Error("bad origin was accepted")));
      ws.on("error", () => {
        /* unexpected-response already resolved */
      });
    });
    expect(status).toBe(403);
  });
});
