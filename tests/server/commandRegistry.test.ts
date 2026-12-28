import { describe, expect, it } from "vitest";
import { CommandRegistry } from "../../src/server/commandRegistry";
import { InMemorySceneStore } from "../../src/server/sceneStore";
import { registerSceneCommands } from "../../src/server/sceneCommands";

describe("CommandRegistry", () => {
  it("registers and lists commands", () => {
    const registry = new CommandRegistry();
    const store = new InMemorySceneStore();
    registerSceneCommands(registry, store);
    const names = registry.list().map((c) => c.name);
    expect(names).toContain("create_scene");
    expect(names).toContain("create_node");
    expect(names.length).toBeGreaterThan(5);
  });

  it("rejects duplicate registration", () => {
    const registry = new CommandRegistry();
    const store = new InMemorySceneStore();
    registerSceneCommands(registry, store);
    expect(() => registerSceneCommands(registry, store)).toThrow();
  });

  it("returns error for unknown command", async () => {
    const registry = new CommandRegistry();
    const result = await registry.execute("nope", {}, { now: () => 1, emit: () => {} });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Unknown command");
  });
});