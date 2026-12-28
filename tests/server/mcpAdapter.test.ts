import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { CommandRegistry } from "../../src/server/commandRegistry";
import { InMemorySceneStore } from "../../src/server/sceneStore";
import { registerSceneCommands } from "../../src/server/sceneCommands";
import { createMcpServer } from "../../src/server/mcpAdapter";

describe("mcp adapter", () => {
  it("lists tools and creates a scene", async () => {
    const registry = new CommandRegistry();
    const store = new InMemorySceneStore();
    registerSceneCommands(registry, store);
    const server = createMcpServer({ registry, store, version: "1.0.0" });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    const client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);

    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name)).toContain("create_scene");

    const result = await client.callTool({ name: "create_scene", arguments: { name: "MCP Scene" } });
    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ text: string }>)[0].text;
    expect(text).toContain("MCP Scene");

    await client.close();
    await server.close();
  });
});