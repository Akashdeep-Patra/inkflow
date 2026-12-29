import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CommandContext, CommandDefinition, CommandRegistry } from "./commandRegistry";
import type { SceneStore } from "./types";

export type McpAdapterOptions = {
  registry: CommandRegistry;
  store: SceneStore;
  version?: string;
  emit?: (event: string, payload: unknown) => void;
};

export function createMcpServer(options: McpAdapterOptions): McpServer {
  const server = new McpServer({
    name: "inkflow",
    version: options.version ?? "1.0.0",
  });

  const ctx: CommandContext = {
    now: () => Date.now(),
    emit: (event: string, payload: unknown) => {
      if (options.emit) options.emit(event, payload);
    },
  };

  for (const command of options.registry.list()) {
    const annotations = {
      readOnlyHint: command.meta.readOnly ?? false,
      destructiveHint: command.meta.destructive ?? false,
      idempotentHint: command.meta.idempotent ?? false,
      openWorldHint: false,
    };
    server.registerTool(
      command.name,
      {
        title: command.meta.title,
        description: command.meta.description,
        inputSchema: command.inputSchema as any,
        annotations,
      },
      (async (args: unknown) => {
        const result = await options.registry.execute(command.name, args ?? {}, ctx);
        const text = result.ok
          ? JSON.stringify(result.data ?? {}, null, 2)
          : `Error: ${result.error ?? "unknown error"}`;
        return {
          content: [{ type: "text" as const, text }],
          structuredContent: result as any,
          isError: !result.ok,
        };
      }) as any,
    );
  }

  server.registerResource(
    "scenes",
    "inkflow://scenes",
    { title: "Scenes", description: "Scenes in the Inkflow workspace.", mimeType: "application/json" },
    async () => {
      let data: unknown;
      if (options.registry.has("list_scenes")) {
        const result = await options.registry.execute("list_scenes", {}, ctx);
        data = result.ok ? result.data : { error: result.error };
      } else {
        data = options.store.list();
      }
      return {
        contents: [{ uri: "inkflow://scenes", mimeType: "application/json", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.registerPrompt(
    "clean_up_selection",
    {
      title: "Clean up selection",
      description: "Tidy and align the current selection.",
      argsSchema: { sceneId: z.string() },
    },
    async ({ sceneId }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Clean up and align the selected elements in scene ${sceneId}. Open the scene in the editor, read get_editor_state, then use align_elements and distribute_elements for small tidy changes.`,
          },
        },
      ],
    }),
  );

  return server;
}

export async function connectMcpToTransport(server: McpServer, transport: any): Promise<void> {
  await server.connect(transport);
}