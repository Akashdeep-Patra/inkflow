import http from "node:http";
import { describe, expect, it } from "vitest";
import { closeServer, createHttpServer } from "../../src/server/httpServer";

describe("http security", () => {
  it("rejects requests without the bearer token when a token is set", async () => {
    const server = createHttpServer({ port: 0, token: "secret" });
    await new Promise<void>((resolve) => server.on("listening", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const status = await new Promise<number>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/health`, (res) => resolve(res.statusCode ?? 0)).on("error", reject);
    });
    expect(status).toBe(401);
    await closeServer(server);
  });

  it("rejects an Origin that is not allowed", async () => {
    const server = createHttpServer({ port: 0, allowedOrigins: ["https://ok.example"] });
    await new Promise<void>((resolve) => server.on("listening", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const status = await new Promise<number>((resolve, reject) => {
      http.get({ host: "127.0.0.1", port, path: "/health", headers: { Origin: "https://evil.example" } }, (res) => resolve(res.statusCode ?? 0)).on("error", reject);
    });
    expect(status).toBe(403);
    await closeServer(server);
  });
});
