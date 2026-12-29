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

  it("accepts requests for configured local domains and their subdomains", async () => {
    const server = createHttpServer({
      port: 0,
      allowedDomains: ["inkflow.com", "inkflow.app", "inflow.com", "inflow.app"],
    });
    await new Promise<void>((resolve) => server.on("listening", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const statusFor = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        http.get({ host: "127.0.0.1", port, path: "/health", headers }, (res) => resolve(res.statusCode ?? 0)).on("error", reject);
      });
    expect(await statusFor({ Host: "app.inkflow.app", Origin: "https://app.inkflow.app" })).toBe(200);
    expect(await statusFor({ Host: "docs.inflow.com", Origin: "http://docs.inflow.com" })).toBe(200);
    // A reverse proxy may rewrite Host to loopback while the browser keeps the domain Origin.
    expect(await statusFor({ Host: `127.0.0.1:${port}`, Origin: "https://inkflow.com" })).toBe(200);
    expect(await statusFor({ Host: "evil.example" })).toBe(403);
    expect(await statusFor({ Host: "inkflow.com.evil.example" })).toBe(403);
    expect(await statusFor({ Host: "app.inkflow.com", Origin: "https://evil.example" })).toBe(403);
    await closeServer(server);
  });
});
