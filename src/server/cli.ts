#!/usr/bin/env bun
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { bootstrapServer } from "./index";
import { CommandRegistry } from "./commandRegistry";
import { FileSceneStore } from "./fileSceneStore";
import { registerSceneCommands } from "./sceneCommands";
import { registerExtendedCommands } from "./extendedCommands";
import { z } from "zod";
import { getVersion } from "./version";

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index !== -1 && index + 1 < process.argv.length) return process.argv[index + 1];
  return undefined;
}
if (process.argv.includes("--version") || process.argv.includes("-v")) {
  console.log(getVersion());
  process.exit(0);
}

const portArg = argValue("--port");
const port = Number(portArg ?? process.env.INKFLOW_PORT ?? 47821);
const hostArg = argValue("--host");
const host = hostArg ?? process.env.INKFLOW_HOST ?? "127.0.0.1";
const idleArg = argValue("--idle");
const idleTimeout = Number(idleArg ?? process.env.INKFLOW_IDLE_TIMEOUT ?? 0) || undefined;
const dataRoot = process.env.INKFLOW_DATA_DIR ?? path.join(os.tmpdir(), "inkflow");
const packageRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const appDir = process.env.INKFLOW_APP_DIR ?? path.join(packageRoot, "dist");
const staticDir = process.env.INKFLOW_STATIC_DIR ?? path.join(appDir, "client");

const store = new FileSceneStore({ root: dataRoot });
const registry = new CommandRegistry();
const ctx = { now: () => Date.now(), emit: () => {} };
registerSceneCommands(registry, store);
registerExtendedCommands(registry, store, ctx);
registry.register({
  name: "version",
  meta: { title: "Version", description: "Get the inkflow version." },
  inputSchema: z.object({}),
  handler: async () => ({ ok: true, data: { version: getVersion() } }),
});

const handle = bootstrapServer({
  port,
  host,
  store,
  registry,
  staticDir,
  appDir,
  token: process.env.INKFLOW_TOKEN,
  idleTimeout,
});

async function shutdown() {
  handle.sessions.dispose();
  handle.httpServer.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
