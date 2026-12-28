import { describe, expect, it } from "vitest";
import { CommandRegistry } from "../../src/server/commandRegistry";
import { InMemorySceneStore } from "../../src/server/sceneStore";
import { registerSceneCommands } from "../../src/server/sceneCommands";
import { registerExtendedCommands } from "../../src/server/extendedCommands";

describe("extended commands", () => {
  it("exports and imports a scene", async () => {
    const registry = new CommandRegistry();
    const store = new InMemorySceneStore();
    const ctx = { now: () => 1000, emit: () => {} };
    registerSceneCommands(registry, store);
    registerExtendedCommands(registry, store, ctx);

    const created = await registry.execute("create_scene", { name: "A" }, ctx);
    const sceneId = (created.data as { id: string }).id;

    const exported = await registry.execute("export_scene", { sceneId, format: "json" }, ctx);
    expect(exported.ok).toBe(true);
    const imported = await registry.execute(
      "import_scene",
      { scene: { name: "B", nodes: [] } },
      ctx,
    );
    expect(imported.ok).toBe(true);
  });

  it("saves and inserts a library item", async () => {
    const registry = new CommandRegistry();
    const store = new InMemorySceneStore();
    const ctx = { now: () => 1000, emit: () => {} };
    registerSceneCommands(registry, store);
    registerExtendedCommands(registry, store, ctx);

    const saved = await registry.execute("save_to_library", { name: "L", elements: [] }, ctx);
    expect(saved.ok).toBe(true);
    const list = await registry.execute("list_library", {}, ctx);
    expect(list.ok).toBe(true);
    const set = await registry.execute("set_settings", { settings: { theme: "dark" } }, ctx);
    expect(set.ok).toBe(true);
    const get = await registry.execute("get_settings", {}, ctx);
    expect(get.ok).toBe(true);
  });
});
