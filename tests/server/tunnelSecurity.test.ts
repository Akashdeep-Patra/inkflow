import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocket } from "ws";
import { describe, expect, it } from "vitest";
import { bootstrapServer } from "../../src/server/index";
import { closeServer } from "../../src/server/httpServer";

const originalHome = process.env.HOME;
const originalNoInstance = process.env.INKFLOW_NO_INSTANCE;

function tempHome(): string {
  return mkdtempSync(path.join(tmpdir(), "inkflow-tunnel-security-"));
}

async function waitForListening(server: http.Server): Promise<void> {
  if (server.listening) return;
  await new Promise<void>((resolve) => server.once("listening", resolve));
}

function getPort(server: http.Server): number {
  const address = server.address();
  return typeof address === "object" && address ? address.port : 0;
}

function request(
  port: number,
  method: string,
  pathname: string,
  headers: Record<string, string>,
  body?: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method, path: pathname, headers: { connection: "close", ...headers }, agent: false },
      (res) => {
        let text = "";
        res.on("data", (chunk) => {
          text += String(chunk);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function withServer(fn: (port: number, close: () => Promise<void>) => Promise<void>): Promise<void> {
  const home = tempHome();
  process.env.HOME = home;
  process.env.INKFLOW_NO_INSTANCE = "1";
  const handle = bootstrapServer({
    port: 0,
    tunnelProvider: "local",
    idleTimeout: 60_000,
    onIdle: () => {},
  });
  const close = async () => {
    await handle.tunnel.stop();
    handle.bridge.close();
    handle.sessions.dispose();
    handle.httpServer.closeAllConnections?.();
    await closeServer(handle.httpServer);
  };
  try {
    await waitForListening(handle.httpServer);
    await handle.tunnel.start(undefined, "https://calm-test.trycloudflare.com");
    await fn(getPort(handle.httpServer), close);
  } finally {
    await close();
    process.env.HOME = originalHome;
    if (originalNoInstance === undefined) delete process.env.INKFLOW_NO_INSTANCE;
    else process.env.INKFLOW_NO_INSTANCE = originalNoInstance;
  }
}

const tunnelHeaders = {
  Host: "calm-test.trycloudflare.com",
  Origin: "https://calm-test.trycloudflare.com",
};

describe("tunnel security guardrails", () => {
  it("blocks tunnel control routes from the public tunnel host", async () => {
    await withServer(async (port) => {
      expect((await request(port, "GET", "/api/tunnel", tunnelHeaders)).status).toBe(403);
      expect(
        (await request(port, "POST", "/api/tunnel", { ...tunnelHeaders, "content-type": "application/json" }, "{}"))
          .status,
      ).toBe(403);
      expect((await request(port, "DELETE", "/api/tunnel", tunnelHeaders)).status).toBe(403);
    });
  });

  it("blocks new live sessions and the MCP endpoint from the tunnel host", async () => {
    await withServer(async (port) => {
      const create = await request(
        port,
        "POST",
        "/api/sessions",
        { ...tunnelHeaders, "content-type": "application/json" },
        JSON.stringify({}),
      );
      expect(create.status).toBe(403);
      expect(create.body).toMatch(/Start a live session from the Inkflow tab/i);

      expect((await request(port, "GET", "/mcp", tunnelHeaders)).status).toBe(403);
    });
  });

  it("keeps tunnel control available on the local host", async () => {
    await withServer(async (port) => {
      const local = await request(port, "GET", "/api/tunnel", { Host: `127.0.0.1:${port}` });
      expect(local.status).toBe(200);
      expect(JSON.parse(local.body).publicUrl).toBe("https://calm-test.trycloudflare.com");
      const stopped = await request(port, "DELETE", "/api/tunnel", { Host: `127.0.0.1:${port}` });
      expect(stopped.status).toBe(200);
      expect(JSON.parse(stopped.body).status).toBe("stopped");
    });
  });

  it("refuses the MCP browser bridge on the tunnel host", async () => {
    await withServer(async (port) => {
      const status = await new Promise<number>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/api/agent`, {
          headers: { Host: "calm-test.trycloudflare.com", Origin: "https://calm-test.trycloudflare.com" },
        });
        ws.on("open", () => {
          ws.close();
          resolve(101);
        });
        ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
        ws.on("error", () => resolve(-1));
      });
      expect(status).toBe(403);
    });
  });
});
