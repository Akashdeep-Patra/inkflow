import { describe, expect, it } from "vitest";
import { CommandRegistry } from "../../src/server/commandRegistry";
import { InMemorySceneStore } from "../../src/server/sceneStore";
import { registerSceneCommands } from "../../src/server/sceneCommands";

describe("scene commands", () => {
  it("creates a scene and adds a node", async () => {
    const registry = new CommandRegistry();
    const store = new InMemorySceneStore();
    registerSceneCommands(registry, store);
    const ctx = { now: () => 1000, emit: () => {} };

    const created = await registry.execute("create_scene", { name: "Test" }, ctx);
    expect(created.ok).toBe(true);
    const sceneId = (created.data as { id: string }).id;

    const nodeResult = await registry.execute(
      "create_node",
      { sceneId, node: { type: "rect", x: 10, y: 20, width: 100, height: 50 } },
      ctx,
    );
    expect(nodeResult.ok).toBe(true);

    const tree = await registry.execute("get_scene_tree", { sceneId }, ctx);
    expect(tree.ok).toBe(true);
    const data = tree.data as { nodes: unknown[] };
    expect(data.nodes).toHaveLength(1);

    const deleted = await registry.execute("delete_scene", { sceneId }, ctx);
    expect(deleted.ok).toBe(true);
  });

  it("rejects invalid input", async () => {
    const registry = new CommandRegistry();
    const store = new InMemorySceneStore();
    registerSceneCommands(registry, store);
    const ctx = { now: () => 1000, emit: () => {} };
    const result = await registry.execute("create_node", { sceneId: "missing", node: { type: "rect", x: 0, y: 0, width: 1, height: 1 } }, ctx);
    expect(result.ok).toBe(false);
  });
});