import type { Scene, SceneNode, SceneStore } from "./types";

let counter = 0;
const newId = (prefix: string) => `${prefix}-${++counter}-${Date.now().toString(36)}`;

export class InMemorySceneStore implements SceneStore {
  private scenes = new Map<string, Scene>();

  list(): Scene[] {
    return [...this.scenes.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): Scene | undefined {
    return this.scenes.get(id);
  }

  create(name: string): Scene {
    const now = Date.now();
    const scene: Scene = {
      id: newId("scene"),
      name: name || "Untitled",
      nodes: [],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.scenes.set(scene.id, scene);
    return scene;
  }

  update(id: string, patch: Partial<Scene>): Scene | undefined {
    const scene = this.scenes.get(id);
    if (!scene) return undefined;
    const next: Scene = {
      ...scene,
      ...patch,
      id: scene.id,
      revision: scene.revision + 1,
      updatedAt: Date.now(),
    };
    this.scenes.set(id, next);
    return next;
  }

  delete(id: string): boolean {
    return this.scenes.delete(id);
  }

  addNode(sceneId: string, node: SceneNode): Scene | undefined {
    const scene = this.scenes.get(sceneId);
    if (!scene) return undefined;
    const next: Scene = {
      ...scene,
      nodes: [...scene.nodes, node],
      revision: scene.revision + 1,
      updatedAt: Date.now(),
    };
    this.scenes.set(sceneId, next);
    return next;
  }

  updateNode(sceneId: string, nodeId: string, patch: Partial<SceneNode>): Scene | undefined {
    const scene = this.scenes.get(sceneId);
    if (!scene) return undefined;
    const index = scene.nodes.findIndex((n) => n.id === nodeId);
    if (index === -1) return undefined;
    const nodes = [...scene.nodes];
    nodes[index] = { ...nodes[index], ...patch };
    const next: Scene = { ...scene, nodes, revision: scene.revision + 1, updatedAt: Date.now() };
    this.scenes.set(sceneId, next);
    return next;
  }

  deleteNodes(sceneId: string, nodeIds: string[]): Scene | undefined {
    const scene = this.scenes.get(sceneId);
    if (!scene) return undefined;
    const set = new Set(nodeIds);
    const next: Scene = {
      ...scene,
      nodes: scene.nodes.filter((n) => !set.has(n.id)),
      revision: scene.revision + 1,
      updatedAt: Date.now(),
    };
    this.scenes.set(sceneId, next);
    return next;
  }

  clear(): void {
    this.scenes.clear();
    counter = 0;
  }
}