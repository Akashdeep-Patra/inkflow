import { z } from "zod";
import type { SceneStore } from "./types";
import type { CommandContext, CommandDefinition, CommandResult, SceneNode } from "./types";

const sceneIdSchema = z.object({ sceneId: z.string().min(1) });
const createSceneSchema = z.object({ name: z.string().optional() });
const createNodeSchema = z.object({
  sceneId: z.string().min(1),
  node: z.object({
    type: z.enum(["rect", "ellipse", "diamond", "text", "arrow", "line", "frame"]),
    x: z.number(),
    y: z.number(),
    width: z.number().nonnegative(),
    height: z.number().nonnegative(),
    text: z.string().optional(),
    strokeColor: z.string().optional(),
    backgroundColor: z.string().optional(),
    opacity: z.number().min(0).max(1).optional(),
  }),
});
const updateNodeSchema = z.object({
  sceneId: z.string().min(1),
  nodeId: z.string().min(1),
  patch: z.record(z.string(), z.unknown()),
});
const deleteNodesSchema = z.object({
  sceneId: z.string().min(1),
  nodeIds: z.array(z.string().min(1)).min(1),
});

function ok(data: unknown, revision?: number, affectedIds?: string[]): CommandResult {
  return { ok: true, data, revision, affectedIds };
}

function fail(error: string): CommandResult {
  return { ok: false, error };
}

export function createSceneCommands(store: SceneStore): CommandDefinition[] {
  return [
  {
    name: "list_scenes",
    meta: { title: "List scenes", description: "List all local scenes.", readOnly: true, idempotent: true },
    inputSchema: z.object({}),
    handler: async (_input, _ctx) => ok(store.list().map((s) => ({ id: s.id, name: s.name, revision: s.revision, nodeCount: s.nodes.length }))),
  },
  {
    name: "create_scene",
    meta: { title: "Create scene", description: "Create a new empty scene." },
    inputSchema: createSceneSchema,
    handler: async (input, ctx) => {
      const parsed = createSceneSchema.safeParse(input);
      if (!parsed.success) return fail(parsed.error.message);
      const scene = store.create(parsed.data.name ?? "Untitled");
      ctx.emit("scene.changed", { sceneId: scene.id, revision: scene.revision });
      return ok({ id: scene.id, name: scene.name, revision: scene.revision }, scene.revision, [scene.id]);
    },
  },
  {
    name: "get_scene",
    meta: { title: "Get scene", description: "Get one scene with all nodes.", readOnly: true, idempotent: true },
    inputSchema: sceneIdSchema,
    handler: async (input) => {
      const parsed = sceneIdSchema.safeParse(input);
      if (!parsed.success) return fail(parsed.error.message);
      const scene = store.get(parsed.data.sceneId);
      if (!scene) return fail("Scene not found");
      return ok(scene, scene.revision);
    },
  },
  {
    name: "get_scene_tree",
    meta: { title: "Get scene tree", description: "Get a compact outline of scene nodes.", readOnly: true, idempotent: true },
    inputSchema: sceneIdSchema,
    handler: async (input) => {
      const parsed = sceneIdSchema.safeParse(input);
      if (!parsed.success) return fail(parsed.error.message);
      const scene = store.get(parsed.data.sceneId);
      if (!scene) return fail("Scene not found");
      return ok(
        {
          id: scene.id,
          name: scene.name,
          revision: scene.revision,
          nodes: scene.nodes.map((n) => ({ id: n.id, type: n.type, x: n.x, y: n.y, width: n.width, height: n.height })),
        },
        scene.revision,
      );
    },
  },
  {
    name: "create_node",
    meta: { title: "Create node", description: "Add a shape to a scene." },
    inputSchema: createNodeSchema,
    handler: async (input, ctx) => {
      const parsed = createNodeSchema.safeParse(input);
      if (!parsed.success) return fail(parsed.error.message);
      const node: SceneNode = {
        id: `node-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        type: parsed.data.node.type,
        x: parsed.data.node.x,
        y: parsed.data.node.y,
        width: parsed.data.node.width,
        height: parsed.data.node.height,
        text: parsed.data.node.text,
        strokeColor: parsed.data.node.strokeColor,
        backgroundColor: parsed.data.node.backgroundColor,
        opacity: parsed.data.node.opacity,
      };
      const scene = store.addNode(parsed.data.sceneId, node);
      if (!scene) return fail("Scene not found");
      ctx.emit("scene.changed", { sceneId: scene.id, revision: scene.revision });
      return ok({ sceneId: scene.id, nodeId: node.id, revision: scene.revision }, scene.revision, [node.id]);
    },
  },
  {
    name: "update_node",
    meta: { title: "Update node", description: "Update geometry or style of a node." },
    inputSchema: updateNodeSchema,
    handler: async (input, ctx) => {
      const parsed = updateNodeSchema.safeParse(input);
      if (!parsed.success) return fail(parsed.error.message);
      const scene = store.updateNode(parsed.data.sceneId, parsed.data.nodeId, parsed.data.patch as Partial<SceneNode>);
      if (!scene) return fail("Scene or node not found");
      ctx.emit("scene.changed", { sceneId: scene.id, revision: scene.revision });
      return ok({ sceneId: scene.id, nodeId: parsed.data.nodeId, revision: scene.revision }, scene.revision, [parsed.data.nodeId]);
    },
  },
  {
    name: "delete_nodes",
    meta: { title: "Delete nodes", description: "Delete nodes from a scene.", destructive: true },
    inputSchema: deleteNodesSchema,
    handler: async (input, ctx) => {
      const parsed = deleteNodesSchema.safeParse(input);
      if (!parsed.success) return fail(parsed.error.message);
      const scene = store.deleteNodes(parsed.data.sceneId, parsed.data.nodeIds);
      if (!scene) return fail("Scene not found");
      ctx.emit("scene.changed", { sceneId: scene.id, revision: scene.revision });
      return ok({ sceneId: scene.id, deleted: parsed.data.nodeIds, revision: scene.revision }, scene.revision, parsed.data.nodeIds);
    },
  },
  {
    name: "delete_scene",
    meta: { title: "Delete scene", description: "Delete a scene.", destructive: true },
    inputSchema: sceneIdSchema,
    handler: async (input, ctx) => {
      const parsed = sceneIdSchema.safeParse(input);
      if (!parsed.success) return fail(parsed.error.message);
      const deleted = store.delete(parsed.data.sceneId);
      if (!deleted) return fail("Scene not found");
      ctx.emit("scene.deleted", { sceneId: parsed.data.sceneId });
      return ok({ deleted: parsed.data.sceneId });
    },
  },
  ];
}

export function registerSceneCommands(registry: { register: (c: CommandDefinition) => void }, store: SceneStore): void {
  for (const command of createSceneCommands(store)) registry.register(command);
}