#!/usr/bin/env bun
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import http from "node:http";
import { spawn } from "node:child_process";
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

const daemonMode = process.argv.includes("--daemon");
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

const daemonInfoPath = path.join(os.homedir(), ".inkflow", "daemon.json");

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readDaemonInfo(): { pid: number; port: number } | null {
  try {
    const raw = fs.readFileSync(daemonInfoPath, "utf8");
    const info = JSON.parse(raw);
    if (typeof info?.pid === "number" && typeof info?.port === "number") return info;
  } catch {}
  return null;
}

function writeDaemonInfo() {
  fs.mkdirSync(path.dirname(daemonInfoPath), { recursive: true });
  fs.writeFileSync(daemonInfoPath, JSON.stringify({ pid: process.pid, port }, null, 2));
}

function removeDaemonInfo() {
  try {
    fs.unlinkSync(daemonInfoPath);
  } catch {}
}

// If a daemon is already running, wake it instead of starting a second server.
if (!daemonMode && process.env.INKFLOW_NO_DAEMON_CHECK !== "1") {
  const info = readDaemonInfo();
  if (info && isPidAlive(info.pid)) {
    try {
      http.get(`http://${host}:${info.port}/`, (res) => res.resume()).on("error", () => {});
    } catch {}
    console.log(`Inkflow daemon is running (pid ${info.pid}).`);
    console.log(`Open http://127.0.0.1:${info.port}/`);
    process.exit(0);
  }
}

function isScriptMode(): boolean {
  return !!process.argv[1] && process.argv[1].endsWith("cli.ts");
}

function spawnServerChild() {
  const args = ["--port", String(port), "--host", host];
  if (idleTimeout) args.push("--idle", String(idleTimeout));
  const env = { ...process.env, INKFLOW_NO_DAEMON_CHECK: "1" };
  if (isScriptMode()) {
    return spawn(process.argv[0], [process.argv[1], ...args], { stdio: "inherit", env });
  }
  return spawn(process.execPath, args, { stdio: "inherit", env });
}

if (daemonMode) {
  writeDaemonInfo();
  let child: ReturnType<typeof spawn> | null = null;
  let starting = false;
  let idleListener: http.Server | null = null;
  let crashTimer: ReturnType<typeof setTimeout> | null = null;

  const startChild = () => {
    if (child || starting) return;
    starting = true;
    const spawnNow = () => {
      child = spawnServerChild();
      starting = false;
      child.on("error", () => {
        child = null;
        if (crashTimer) clearTimeout(crashTimer);
        crashTimer = setTimeout(startChild, 5000);
        crashTimer.unref?.();
      });
      child.on("exit", (code) => {
        child = null;
        if (code === 0) {
          // Idle exit: keep daemon alive and listen for a wake request.
          startIdleListener();
        } else {
          // Crash: restart after a short delay.
          if (crashTimer) clearTimeout(crashTimer);
          crashTimer = setTimeout(startChild, 5000);
          crashTimer.unref?.();
        }
      });
    };
    if (idleListener) {
      const listener = idleListener;
      idleListener = null;
      try { (listener as any).closeAllConnections?.(); } catch {}
      listener.close(() => spawnNow());
    } else {
      spawnNow();
    }
  };

  const startIdleListener = () => {
    if (idleListener) return;
    const server = http.createServer((_req, res) => {
      res.statusCode = 503;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Retry-After", "2");
      res.end(
        "<!doctype html><html><head><meta http-equiv=\"refresh\" content=\"2\"><title>Starting Inkflow</title></head><body>Starting Inkflow… please wait.</body></html>"
      );
      if (!child && !starting) startChild();
    });
    server.on("error", () => {
      if (idleListener === server) idleListener = null;
      // If the port is still busy, try again later.
      if (crashTimer) clearTimeout(crashTimer);
      crashTimer = setTimeout(startIdleListener, 2000);
      crashTimer.unref?.();
    });
    server.listen(port, host, () => {});
    idleListener = server;
  };

  const shutdown = () => {
    if (crashTimer) clearTimeout(crashTimer);
    removeDaemonInfo();
    if (idleListener) {
      try { (idleListener as any).closeAllConnections?.(); } catch {}
      idleListener.close();
    }
    if (child) {
      try { child.kill("SIGTERM"); } catch {}
    }
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  startChild();
  // Keep the event loop alive. The interval is the daemon's heartbeat.
  const heartbeat = setInterval(() => {}, 60_000);
  void heartbeat;
} else {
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
}
