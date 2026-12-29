import { describe, expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/server/commandRegistry";
import { createBrowserCommands } from "../../src/server/browserCommands";
import type { AgentBridge } from "../../src/server/agentBridge";
import { TunnelManager, tunnelUrlFromOutput } from "../../src/server/tunnel";

const ctx = { now: () => Date.now(), emit: () => {} };

describe("share tunnels", () => {
  it("extracts public URLs from tunnel provider output", () => {
    expect(
      tunnelUrlFromOutput(
        "cloudflared",
        "INF +--------------------------------------------------------------------------------------------+\n|  https://calm-river-1234.trycloudflare.com  |",
      ),
    ).toBe("https://calm-river-1234.trycloudflare.com");
    expect(
      tunnelUrlFromOutput("localhostrun", "** your connection id is 1 ** https://4e149c01468d24.app.lhr.life"),
    ).toBe("https://4e149c01468d24.app.lhr.life");
    expect(tunnelUrlFromOutput("localtunnel", "your url is: https://quick-lion-42.loca.lt")).toBe(
      "https://quick-lion-42.loca.lt",
    );
    expect(tunnelUrlFromOutput("cloudflared", "no url yet")).toBeNull();
  });

  it("uses the request origin for the local provider and stops cleanly", async () => {
    const manager = new TunnelManager({ provider: "local", port: 47821 });
    const info = await manager.start(undefined, "http://127.0.0.1:47821");
    expect(info).toMatchObject({
      status: "running",
      provider: "local",
      publicUrl: "http://127.0.0.1:47821",
      error: null,
    });
    expect(manager.isRunning()).toBe(true);
    expect(manager.allowedHostnames()).toEqual(["127.0.0.1"]);

    const stopped = await manager.stop();
    expect(stopped.status).toBe("stopped");
    expect(stopped.publicUrl).toBeNull();
    expect(manager.isRunning()).toBe(false);
    expect(manager.allowedHostnames()).toEqual([]);
  });

  it("identifies the public tunnel host and not local hosts", async () => {
    const manager = new TunnelManager({ provider: "local", port: 47821 });
    await manager.start(undefined, "https://calm-test.trycloudflare.com");
    expect(manager.isTunnelHost("calm-test.trycloudflare.com")).toBe(true);
    expect(manager.isTunnelHost("calm-test.trycloudflare.com:443")).toBe(true);
    expect(manager.isTunnelHost("127.0.0.1:47821")).toBe(false);
    expect(manager.isTunnelHost("localhost:47821")).toBe(false);
    expect(manager.isTunnelHost("other.example")).toBe(false);
    await manager.stop();
  });

  it("stops automatically when no host tab is actively sharing", async () => {
    let sharing = true;
    const manager = new TunnelManager({
      provider: "local",
      port: 47821,
      idleTimeoutMs: 20,
      keepAlive: () => sharing,
    });
    await manager.start(undefined, "http://127.0.0.1:47821");
    await new Promise((resolve) => setTimeout(resolve, 45));
    expect(manager.isRunning()).toBe(true);
    sharing = false;
    await new Promise((resolve) => setTimeout(resolve, 70));
    expect(manager.info().status).toBe("stopped");
    expect(manager.info().publicUrl).toBeNull();
  });

  it("rejects a direct LAN URL on loopback and returns a LAN URL when bound to the network", async () => {
    const loopback = new TunnelManager({ provider: "direct", port: 47821, host: "127.0.0.1" });
    await expect(loopback.start()).rejects.toThrow(/loopback/i);
    expect(loopback.info().status).toBe("error");

    const lan = new TunnelManager({
      provider: "direct",
      port: 47821,
      host: "0.0.0.0",
      lanAddress: () => "192.168.1.50",
    });
    const info = await lan.start();
    expect(info).toMatchObject({
      status: "running",
      provider: "direct",
      publicUrl: "http://192.168.1.50:47821",
    });
    expect(lan.allowedHostnames()).toEqual(["192.168.1.50"]);
    await lan.stop();
  });

  it("gives a clear error when the selected provider is not installed", async () => {
    const manager = new TunnelManager({
      provider: "cloudflared",
      port: 47821,
      env: { PATH: "", HOME: "/nonexistent-inkflow-test-home", INKFLOW_CLOUDFLARED: "/nonexistent/cloudflared" },
    });
    await expect(manager.start()).rejects.toThrow(/cloudflared is not installed/i);
    expect(manager.info().available.cloudflared).toBe(false);
  });

  it("controls tunnels through MCP tools", async () => {
    const manager = new TunnelManager({ provider: "local", port: 47821 });
    const bridge = { request: vi.fn() } as unknown as AgentBridge;
    const registry = new CommandRegistry();
    for (const command of createBrowserCommands(bridge, manager)) registry.register(command);

    const started = await registry.execute("start_share_tunnel", { provider: "local" }, ctx);
    expect(started).toMatchObject({ ok: true, data: { status: "running", provider: "local" } });

    const status = await registry.execute("get_share_tunnel", {}, ctx);
    expect(status.ok).toBe(true);
    expect(status.ok && (status.data as { publicUrl: string }).publicUrl).toBe("http://127.0.0.1:47821");

    const stopped = await registry.execute("stop_share_tunnel", {}, ctx);
    expect(stopped).toMatchObject({ ok: true, data: { status: "stopped" } });
    expect(bridge.request).not.toHaveBeenCalled();
  });
});
