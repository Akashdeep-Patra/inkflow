import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { AgentBridge } from "../../src/server/agentBridge";

type Handler = (args: Record<string, unknown>) => unknown;

type TestClient = {
  ws: WebSocket;
  requests: Array<{ command: string; args: Record<string, unknown> }>;
  closed: Promise<void>;
};

const servers: http.Server[] = [];
const clients: TestClient[] = [];
const bridges: AgentBridge[] = [];

async function startBridge(domains?: string[]): Promise<{ bridge: AgentBridge; port: number }> {
  const bridge = new AgentBridge({ timeoutMs: 300, allowedDomains: domains });
  bridges.push(bridge);
  const server = http.createServer((_req, res) => {
    res.statusCode = 200;
    res.end("ok");
  });
  server.on("upgrade", (req, socket, head) => {
    if (!bridge.handleUpgrade(req, socket, head)) socket.destroy();
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { bridge, port };
}

function connect(
  port: number,
  view: "dashboard" | "editor",
  sceneId: string | null,
  handler: Handler,
  options: { origin?: string; sendHello?: boolean } = {},
): Promise<TestClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/agent`, {
      origin: options.origin ?? `http://127.0.0.1:${port}`,
    });
    const requests: TestClient["requests"] = [];
    const client: TestClient = {
      ws,
      requests,
      closed: new Promise((done) => ws.on("close", () => done())),
    };
    ws.on("error", (error) => {
      if (ws.readyState === WebSocket.CONNECTING) reject(error);
    });
    ws.on("unexpected-response", (_req, res) => reject(new Error(`Unexpected server response: ${res.statusCode}`)));
    ws.on("open", () => {
      if (options.sendHello !== false) ws.send(JSON.stringify({ type: "hello", view, sceneId }));
      clients.push(client);
      resolve(client);
    });
    ws.on("message", (raw) => {
      const message = JSON.parse(raw.toString()) as {
        type?: string;
        id?: string;
        command?: string;
        args?: Record<string, unknown>;
      };
      if (message.type !== "request" || !message.id || !message.command) return;
      const args = message.args ?? {};
      requests.push({ command: message.command, args });
      let result: unknown;
      try {
        result = handler(args);
      } catch (error) {
        ws.send(
          JSON.stringify({
            type: "response",
            id: message.id,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
        return;
      }
      if (result === undefined) return;
      ws.send(JSON.stringify({ type: "response", id: message.id, ok: true, data: result }));
    });
  });
}

afterEach(async () => {
  for (const client of clients.splice(0)) {
    try {
      client.ws.close();
    } catch {
      /* already closed */
    }
  }
  for (const bridge of bridges.splice(0)) bridge.close();
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("AgentBridge", () => {
  it("reports no browser and rejects when nobody is connected", async () => {
    const { bridge } = await startBridge();
    expect(bridge.status()).toMatchObject({ connected: false, clientCount: 0, editorOpen: false });
    await expect(bridge.request("get_workspace")).rejects.toThrow(/Open Inkflow in a browser tab/);
    await expect(bridge.request("get_editor_state", {}, { target: "editor" })).rejects.toThrow(
      /Open the scene in the Inkflow editor/,
    );
  });

  it("routes editor commands to the editor tab and shared scene commands to the matching tab", async () => {
    const { bridge, port } = await startBridge();
    const editor = await connect(port, "editor", "scene-1", (args) => ({ from: "editor", args }));
    const dashboard = await connect(port, "dashboard", null, (args) => ({ from: "dashboard", args }));
    // A tab that edits scene-1 must still win for commands about scene-1, even when it connected first.
    const state = await bridge.request("get_editor_state", {}, { target: "editor" });
    expect(state).toEqual({ from: "editor", args: {} });
    const scene = await bridge.request("get_scene", { sceneId: "scene-1" });
    expect(scene).toMatchObject({ from: "editor" });
    // Any shell command goes to the tab that was active last.
    dashboard.ws.send(JSON.stringify({ type: "hello", view: "dashboard", sceneId: null }));
    await new Promise((resolve) => setTimeout(resolve, 15));
    const workspace = await bridge.request("get_workspace");
    expect(workspace).toMatchObject({ from: "dashboard" });
    const status = bridge.status();
    expect(status.connected).toBe(true);
    expect(status.clientCount).toBe(2);
    expect(status.editorOpen).toBe(true);
    expect(status.clients.map((client) => client.view).sort()).toEqual(["dashboard", "editor"]);
    expect(editor.requests.map((r) => r.command)).toEqual(["get_editor_state", "get_scene"]);
    expect(dashboard.requests.map((r) => r.command)).toEqual(["get_workspace"]);
  });

  it("forwards errors from the browser and rejects timed-out or closed requests", async () => {
    const { bridge, port } = await startBridge();
    await connect(port, "dashboard", null, (args) => {
      if (args.fail) throw new Error("Browser failed.");
      if (args.silent) return undefined;
      return { ok: true };
    });
    await expect(bridge.request("test", { fail: true })).rejects.toThrow("Browser failed.");
    await expect(bridge.request("slow", { silent: true }, { timeoutMs: 30 })).rejects.toThrow(/did not answer/);

    const slow = bridge.request("never", { silent: true }, { timeoutMs: 5_000 });
    clients[0]!.ws.close();
    await expect(slow).rejects.toThrow(/browser tab closed/);
  });

  it("accepts allowed local domains in the WebSocket Origin", async () => {
    const { bridge, port } = await startBridge(["inkflow.com", "inkflow.app"]);
    await connect(port, "dashboard", null, () => ({ ok: true }), { origin: "https://app.inkflow.app" });
    await expect(bridge.request("get_workspace")).resolves.toEqual({ ok: true });
    await expect(
      connect(port, "dashboard", null, () => ({ ok: true }), { origin: "https://inkflow.app.evil.example" }),
    ).rejects.toThrow(/403|Unexpected server response/);
  });

  it("refuses cross-origin WebSocket upgrades", async () => {
    const { port } = await startBridge(["inkflow.com", "inkflow.app"]);
    const status = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/api/agent`, { origin: "http://evil.example" });
      ws.on("unexpected-response", (_req, res) => {
        resolve(res.statusCode ?? 0);
        ws.terminate();
      });
      ws.on("open", () => reject(new Error("cross-origin connection was accepted")));
      ws.on("error", () => {
        /* unexpected-response already resolved */
      });
    });
    expect(status).toBe(403);
  });

  it("closes cleanly and rejects pending requests", async () => {
    const { bridge, port } = await startBridge();
    await connect(port, "dashboard", null, () => undefined);
    const pending = bridge.request("never", {}, { timeoutMs: 5_000 });
    bridge.close();
    await expect(pending).rejects.toThrow(/server stopped/);
    expect(bridge.status().connected).toBe(false);
  });
});
