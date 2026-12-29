import { describe, expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/server/commandRegistry";
import { createBrowserCommands } from "../../src/server/browserCommands";
import type { AgentBridge } from "../../src/server/agentBridge";

const ctx = { now: () => Date.now(), emit: () => {} };

function setup(result: unknown = { ok: true }) {
  const request = vi.fn().mockResolvedValue(result);
  const bridge = { request } as unknown as AgentBridge;
  const registry = new CommandRegistry();
  for (const command of createBrowserCommands(bridge)) registry.register(command);
  return { request, registry };
}

describe("browser MCP commands", () => {
  it("answers app_status locally from the bridge", async () => {
    const request = vi.fn();
    const bridge = {
      request,
      status: () => ({ connected: true, clientCount: 1, editorOpen: false, clients: [{ id: "c1", view: "dashboard", sceneId: null }] }),
    } as unknown as AgentBridge;
    const registry = new CommandRegistry();
    for (const command of createBrowserCommands(bridge)) registry.register(command);
    const result = await registry.execute("app_status", {}, ctx);
    expect(result).toEqual({
      ok: true,
      data: { connected: true, clientCount: 1, editorOpen: false, clients: [{ id: "c1", view: "dashboard", sceneId: null }] },
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("registers workspace, editor, export, and live-session tools", () => {
    const { registry } = setup();
    const names = registry.list().map((command) => command.name);
    for (const name of [
      "get_workspace",
      "list_scenes",
      "create_scene",
      "update_scene",
      "delete_scene",
      "open_scene",
      "get_scene",
      "export_scene",
      "get_editor_state",
      "add_element",
      "update_elements",
      "align_elements",
      "distribute_elements",
      "set_style",
      "set_scene_lock",
      "undo",
      "redo",
      "import_mermaid",
      "export_wireframe_html",
      "start_presentation",
      "set_view",
      "start_live_session",
      "get_share_tunnel",
      "start_share_tunnel",
      "stop_share_tunnel",
      "create_live_invite",
      "revoke_live_invite",
      "take_host",
      "list_collections",
      "create_collection",
      "list_library",
      "save_to_library",
      "list_comments",
      "add_comment",
      "get_settings",
      "set_settings",
      "create_backup",
      "restore_backup",
      "export_backup_zip",
      "restore_backup_zip",
    ]) {
      expect(names).toContain(name);
    }
    // Legacy server-store node tools are replaced by real editor element tools.
    expect(names).not.toContain("create_node");
  });

  it("forwards parsed arguments and targets editor tools at the editor", async () => {
    const { request, registry } = setup();
    const created = await registry.execute("create_scene", { name: "Plan", open: true }, ctx);
    expect(created).toEqual({ ok: true, data: { ok: true } });
    expect(request).toHaveBeenCalledWith("create_scene", { name: "Plan", open: true }, { target: "any", sceneId: undefined });

    request.mockClear();
    await registry.execute("align_elements", { ids: ["a", "b"], alignment: "left" }, ctx);
    expect(request).toHaveBeenCalledWith(
      "align_elements",
      { ids: ["a", "b"], alignment: "left" },
      { target: "editor", sceneId: undefined },
    );

    request.mockClear();
    await registry.execute("get_scene", { sceneId: "s1" }, ctx);
    expect(request).toHaveBeenCalledWith("get_scene", { sceneId: "s1" }, { target: "any", sceneId: "s1" });

    request.mockClear();
    await registry.execute("export_scene", { format: "png", sceneId: "s1" }, ctx);
    expect(request).toHaveBeenCalledWith(
      "export_scene",
      { format: "png", sceneId: "s1" },
      { target: "any", sceneId: "s1" },
    );

    request.mockClear();
    await registry.execute("get_editor_state", {}, ctx);
    expect(request).toHaveBeenCalledWith("get_editor_state", {}, { target: "editor", sceneId: undefined });
  });

  it("validates arguments and turns bridge errors into failed results", async () => {
    const { registry } = setup();
    const invalid = await registry.execute("start_live_session", { permission: "owner" }, ctx);
    expect(invalid.ok).toBe(false);
    expect(invalid.error).toMatch(/permission|invalid/i);

    const missing = await registry.execute("delete_elements", { ids: [] }, ctx);
    expect(missing.ok).toBe(false);
    expect(missing.error).toMatch(/ids|array|at least/i);

    const { registry: failing, request } = setup();
    request.mockRejectedValueOnce(new Error("Open Inkflow in a browser tab first."));
    const failed = await failing.execute("create_scene", {}, ctx);
    expect(failed).toEqual({ ok: false, error: "Open Inkflow in a browser tab first." });
  });

  it("exposes a JSON-schema-friendly input schema for MCP clients", async () => {
    const { registry } = setup();
    const command = registry.list().find((entry) => entry.name === "add_element")!;
    expect(command.inputSchema).toBeTruthy();
    expect(command.meta.description).toMatch(/element/i);
    expect(command.meta.readOnly).toBeUndefined();
  });
});
