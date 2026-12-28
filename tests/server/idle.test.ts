import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bootstrapServer } from "../../src/server/index";
import { closeServer } from "../../src/server/httpServer";

const originalHome = process.env.HOME;

async function withTempHome<T>(fn: () => Promise<T>): Promise<T> {
  const dir = mkdtempSync(path.join(tmpdir(), "inkflow-home-"));
  process.env.HOME = dir;
  try {
    return await fn();
  } finally {
    if (originalHome !== undefined) process.env.HOME = originalHome;
    else delete process.env.HOME;
  }
}

async function waitForListening(server: http.Server): Promise<void> {
  if (server.listening) return;
  await new Promise<void>((resolve) => server.once("listening", resolve));
}

function getPort(server: http.Server): number {
  const address = server.address();
  return typeof address === "object" && address ? address.port : 0;
}

function get(port: number, pathname: string): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${port}${pathname}`, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", reject);
  });
}

describe("idle timeout", () => {
  it("calls onIdle after the idle timeout with no requests", async () => {
    await withTempHome(async () => {
      let onIdleCalled = false;
      const handle = bootstrapServer({
        port: 0,
        idleTimeout: 100,
        onIdle: () => {
          onIdleCalled = true;
        },
      });
      await waitForListening(handle.httpServer);
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(onIdleCalled).toBe(true);
      await closeServer(handle.httpServer);
    });
  });

  it("resets the idle timer on each request", async () => {
    await withTempHome(async () => {
      let onIdleCalled = false;
      const handle = bootstrapServer({
        port: 0,
        idleTimeout: 150,
        onIdle: () => {
          onIdleCalled = true;
        },
      });
      await waitForListening(handle.httpServer);
      const port = getPort(handle.httpServer);
      await get(port, "/");
      await new Promise((resolve) => setTimeout(resolve, 120));
      expect(onIdleCalled).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(onIdleCalled).toBe(true);
      await closeServer(handle.httpServer);
    });
  });
});
