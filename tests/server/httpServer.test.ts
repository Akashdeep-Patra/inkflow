import http from "node:http";
import { describe, expect, it } from "vitest";
import { closeServer, createHttpServer } from "../../src/server/httpServer";

describe("http server", () => {
  it("serves health", async () => {
    const server = createHttpServer({ port: 0, onHealth: () => ({ ok: true }) });
    await new Promise<void>((resolve) => server.on("listening", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const body = await new Promise<string>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/health`, (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => resolve(data));
      }).on("error", reject);
    });
    expect(JSON.parse(body)).toEqual({ ok: true });
    await closeServer(server);
  });

  it("returns 404 for unknown route", async () => {
    const server = createHttpServer({ port: 0 });
    await new Promise<void>((resolve) => server.on("listening", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const status = await new Promise<number>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/nope`, (res) => resolve(res.statusCode ?? 0)).on("error", reject);
    });
    expect(status).toBe(404);
    await closeServer(server);
  });
});