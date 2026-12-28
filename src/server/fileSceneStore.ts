import * as fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Scene, SceneNode, SceneStore } from "./types";

export type FileSceneStoreOptions = {
  root: string;
};

const newId = (prefix: string) => `${prefix}-${randomUUID()}`;

export class FileSceneStore implements SceneStore {
  readonly root: string;
  private dir: string;

  constructor(options: FileSceneStoreOptions) {
    this.root = options.root;
    this.dir = path.join(options.root, "scenes");
  }

  private filePath(id: string): string {
    return path.join(this.dir, `${id}.inkflow`);
  }

  private async readFile(id: string): Promise<Scene | undefined> {
    const file = this.filePath(id);
    try {
      const text = fs.readFileSync(file, "utf8");
      return JSON.parse(text) as Scene;
    } catch {
      return undefined;
    }
  }

  private writeAtomic(id: string, scene: Scene): void {
    fs.mkdirSync(this.dir, { recursive: true });
    const file = this.filePath(id);
    const tmp = path.join(this.dir, `${id}.${randomUUID()}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(scene, null, 2));
    fs.renameSync(tmp, file);
  }

  list(): Scene[] {
    fs.mkdirSync(this.dir, { recursive: true });
    const entries = fs.readdirSync(this.dir);
    const scenes: Scene[] = [];
    for (const entry of entries) {
      if (!entry.endsWith(".inkflow")) continue;
      const id = entry.replace(/\.inkflow$/, "");
      const scene = this.readFileSync(id);
      if (scene) scenes.push(scene);
    }
    return scenes.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  private readFileSync(id: string): Scene | undefined {
    const file = this.filePath(id);
    try {
      return JSON.parse(fs.readFileSync(file, "utf8")) as Scene;
    } catch {
      return undefined;
    }
  }

  get(id: string): Scene | undefined {
    return this.readFileSync(id);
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
    this.writeAtomic(scene.id, scene);
    return scene;
  }

  update(id: string, patch: Partial<Scene>): Scene | undefined {
    const scene = this.get(id);
    if (!scene) return undefined;
    const next: Scene = {
      ...scene,
      ...patch,
      id: scene.id,
      revision: scene.revision + 1,
      updatedAt: Date.now(),
    };
    this.writeAtomic(id, next);
    return next;
  }

  delete(id: string): boolean {
    try {
      fs.unlinkSync(this.filePath(id));
      return true;
    } catch {
      return false;
    }
  }

  addNode(sceneId: string, node: SceneNode): Scene | undefined {
    const scene = this.get(sceneId);
    if (!scene) return undefined;
    const next: Scene = {
      ...scene,
      nodes: [...scene.nodes, node],
      revision: scene.revision + 1,
      updatedAt: Date.now(),
    };
    this.writeAtomic(sceneId, next);
    return next;
  }

  updateNode(sceneId: string, nodeId: string, patch: Partial<SceneNode>): Scene | undefined {
    const scene = this.get(sceneId);
    if (!scene) return undefined;
    const index = scene.nodes.findIndex((n) => n.id === nodeId);
    if (index === -1) return undefined;
    const nodes = [...scene.nodes];
    nodes[index] = { ...nodes[index], ...patch };
    const next: Scene = { ...scene, nodes, revision: scene.revision + 1, updatedAt: Date.now() };
    this.writeAtomic(sceneId, next);
    return next;
  }

  deleteNodes(sceneId: string, nodeIds: string[]): Scene | undefined {
    const scene = this.get(sceneId);
    if (!scene) return undefined;
    const set = new Set(nodeIds);
    const next: Scene = {
      ...scene,
      nodes: scene.nodes.filter((n) => !set.has(n.id)),
      revision: scene.revision + 1,
      updatedAt: Date.now(),
    };
    this.writeAtomic(sceneId, next);
    return next;
  }
}
