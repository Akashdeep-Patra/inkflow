import { z } from "zod";
import type { CommandContext, CommandDefinition, CommandResult, SceneStore } from "./types";

const exportSceneSchema = z.object({
  sceneId: z.string().min(1),
  format: z.enum(["json", "inkflow"]),
});
const importSceneSchema = z.object({
  name: z.string().optional(),
  scene: z.unknown(),
});
const restoreBackupSchema = z.object({
  scenes: z.array(z.unknown()),
});
const listLibrarySchema = z.object({});
const saveLibrarySchema = z.object({
  name: z.string().min(1),
  elements: z.array(z.unknown()),
});
const insertLibrarySchema = z.object({
  libraryItemId: z.string().min(1),
});
const getSettingsSchema = z.object({});
const setSettingsSchema = z.object({
  settings: z.record(z.string(), z.unknown()),
});

function ok(data: unknown, revision?: number, affectedIds?: string[]): CommandResult {
  return { ok: true, data, revision, affectedIds };
}

function fail(error: string): CommandResult {
  return { ok: false, error };
}

function schemaResult<T>(schema: z.ZodType<T>, input: unknown): T | null {
  const parsed = schema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

type LibraryItem = { id: string; name: string; elements: unknown[]; createdAt: number };

export function createExtendedCommands(store: SceneStore, ctx: CommandContext): CommandDefinition[] {
  return [
    {
      name: "export_scene",
      meta: { title: "Export scene", description: "Export a scene as JSON or .inkflow data.", readOnly: true, idempotent: true },
      inputSchema: exportSceneSchema,
      handler: async (input) => {
        const parsed = schemaResult(exportSceneSchema, input);
        if (!parsed) return fail("Invalid input");
        const scene = store.get(parsed.sceneId);
        if (!scene) return fail("Scene not found");
        if (parsed.format === "json") return ok(scene);
        return ok({ type: "inkflow", sceneId: scene.id, elements: scene.nodes });
      },
    },
    {
      name: "import_scene",
      meta: { title: "Import scene", description: "Import a scene from JSON data." },
      inputSchema: importSceneSchema,
      handler: async (input) => {
        const parsed = schemaResult(importSceneSchema, input);
        if (!parsed) return fail("Invalid input");
        if (!parsed.scene || typeof parsed.scene !== "object") return fail("Scene must be an object");
        const source = parsed.scene as { name?: string; nodes?: unknown[] };
        if (!Array.isArray(source.nodes)) return fail("Scene nodes must be an array");
        const name = parsed.name ?? (typeof source.name === "string" ? source.name : "Imported");
        const scene = store.create(name);
        for (const node of source.nodes) {
          if (!node || typeof node !== "object") continue;
          const added = store.addNode(scene.id, node as never);
          if (!added) return fail("Invalid node in scene");
        }
        return ok({ id: scene.id, name: scene.name, revision: scene.revision }, scene.revision);
      },
    },
    {
      name: "create_backup",
      meta: { title: "Create backup", description: "Return a snapshot of all scenes.", readOnly: true, idempotent: true },
      inputSchema: z.object({}),
      handler: async () => ok({ backups: store.list() }),
    },
    {
      name: "restore_backup",
      meta: { title: "Restore backup", description: "Restore scenes from backup data.", destructive: true },
      inputSchema: restoreBackupSchema,
      handler: async (input) => {
        const parsed = schemaResult(restoreBackupSchema, input);
        if (!parsed) return fail("Invalid input");
        for (const item of parsed.scenes) {
          if (!item || typeof item !== "object") return fail("Invalid scene in backup");
          const source = item as { name?: string; nodes?: unknown[] };
          if (!Array.isArray(source.nodes)) return fail("Scene nodes must be an array");
          const scene = store.create(source.name ?? "Restored");
          for (const node of source.nodes) {
            if (!node || typeof node !== "object") continue;
            const added = store.addNode(scene.id, node as never);
            if (!added) return fail("Invalid node in backup");
          }
        }
        return ok({ restored: parsed.scenes.length });
      },
    },
    {
      name: "list_library",
      meta: { title: "List library", description: "List saved library items.", readOnly: true, idempotent: true },
      inputSchema: listLibrarySchema,
      handler: async (_input) => ok({ items: ctx.library ?? [] }),
    },
    {
      name: "save_to_library",
      meta: { title: "Save to library", description: "Save elements to the library." },
      inputSchema: saveLibrarySchema,
      handler: async (input) => {
        const parsed = schemaResult(saveLibrarySchema, input);
        if (!parsed) return fail("Invalid input");
        if (!ctx.library) ctx.library = [];
        const items = ctx.library;
        const item: LibraryItem = { id: `lib-${Date.now().toString(36)}`, name: parsed.name, elements: parsed.elements, createdAt: Date.now() };
        items.push(item);
        return ok({ items }, undefined, [item.id]);
      },
    },
    {
      name: "insert_from_library",
      meta: { title: "Insert from library", description: "Insert a library item into a scene." },
      inputSchema: insertLibrarySchema,
      handler: async (input) => {
        const parsed = schemaResult(insertLibrarySchema, input);
        if (!parsed) return fail("Invalid input");
        const items = ctx.library ?? [];
        const item = items.find((i) => i.id === parsed.libraryItemId);
        if (!item) return fail("Library item not found");
        return ok({ id: item.id, name: item.name, elements: item.elements });
      },
    },
    {
      name: "get_settings",
      meta: { title: "Get settings", description: "Get current settings.", readOnly: true, idempotent: true },
      inputSchema: getSettingsSchema,
      handler: async (_input) => ok({ settings: ctx.settings ?? {} }),
    },
    {
      name: "set_settings",
      meta: { title: "Set settings", description: "Set settings." },
      inputSchema: setSettingsSchema,
      handler: async (input) => {
        const parsed = schemaResult(setSettingsSchema, input);
        if (!parsed) return fail("Invalid input");
        ctx.settings = parsed.settings;
        return ok({ settings: parsed.settings });
      },
    },
  ];
}

export function registerExtendedCommands(registry: { register: (c: CommandDefinition) => void }, store: SceneStore, ctx: CommandContext): void {
  for (const command of createExtendedCommands(store, ctx)) registry.register(command);
}
