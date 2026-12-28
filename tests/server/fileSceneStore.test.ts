import { describe, expect, it } from "vitest";
import * as path from "node:path";
import * as os from "node:os";
import { FileSceneStore } from "../../src/server/fileSceneStore";
import type { SceneNode } from "../../src/server/types";

describe("FileSceneStore", () => {
  it("creates a scene, adds a node, and reads it back", () => {
    const root = path.join(os.tmpdir(), `inkflow-test-${Date.now()}`);
    const store = new FileSceneStore({ root });
    const scene = store.create("Test");
    expect(store.list()).toHaveLength(1);
    const node: SceneNode = { id: "n1", type: "rect", x: 1, y: 2, width: 10, height: 20 };
    const updated = store.addNode(scene.id, node);
    expect(updated?.nodes).toHaveLength(1);
    const found = store.get(scene.id);
    expect(found?.nodes[0]?.id).toBe("n1");
  });

  it("deletes a scene", () => {
    const root = path.join(os.tmpdir(), `inkflow-test-${Date.now()}`);
    const store = new FileSceneStore({ root });
    const scene = store.create("Temp");
    expect(store.delete(scene.id)).toBe(true);
    expect(store.list()).toHaveLength(0);
  });
});
