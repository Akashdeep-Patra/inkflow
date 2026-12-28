import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { closeServer, createHttpServer } from "../../src/server/httpServer";

describe("static file server", () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    for (const server of servers.splice(0)) await closeServer(server);
  });

  it("serves index.html and a css file from staticDir", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "inkflow-static-"));
    fs.writeFileSync(path.join(root, "index.html"), "<html>ok</html>");
    fs.writeFileSync(path.join(root, "style.css"), "body{}");
    const server = createHttpServer({ port: 0, staticDir: root });
    servers.push(server);
    await new Promise<void>((resolve) => {
      if (server.listening) resolve();
      else server.once("listening", resolve);
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    if (!port) throw new Error("server did not start");
    const get = (path: string) => new Promise<{ status: number; body: string }>((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}${path}`, (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: data }));
      }).on("error", reject);
    });
    const index = await get("/");
    expect(index.status).toBe(200);
    expect(index.body).toContain("ok");
    const css = await get("/style.css");
    expect(css.status).toBe(200);
    expect(css.body).toBe("body{}");
  });
});
