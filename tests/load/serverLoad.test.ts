import { describe, expect, it } from "vitest";
import { CommandRegistry } from "../../src/server/commandRegistry";
import { InMemorySceneStore } from "../../src/server/sceneStore";
import { registerSceneCommands } from "../../src/server/sceneCommands";

describe("server load", () => {
  it("handles 1000 node creations under 1 second", async () => {
    const registry = new CommandRegistry();
    const store = new InMemorySceneStore();
    registerSceneCommands(registry, store);
    const ctx = { now: () => 1, emit: () => {} };
    const created = await registry.execute("create_scene", { name: "Load" }, ctx);
    const sceneId = (created.data as { id: string }).id;

    const start = Date.now();
    for (let i = 0; i < 1000; i++) {
      await registry.execute("create_node", { sceneId, node: { type: "rect", x: i, y: i, width: 10, height: 10 } }, ctx);
    }
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(1000);
    const tree = await registry.execute("get_scene_tree", { sceneId }, ctx);
    expect((tree.data as { nodes: unknown[] }).nodes).toHaveLength(1000);
  });
});