import readline from "node:readline";
import { readInstanceFile } from "./instance";

type JsonRpcMessage = {
  jsonrpc?: string;
  id?: unknown;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string };
};

const ENDPOINT_TEMPLATE = "http://127.0.0.1:{port}/mcp";

function log(...args: unknown[]): void {
  console.error(...args);
}

function resolveTarget(): { url: string; token: string } | null {
  const fromEnvUrl = process.env.INKFLOW_MCP_URL;
  if (fromEnvUrl) {
    const url = new URL(fromEnvUrl);
    const token = process.env.INKFLOW_MCP_TOKEN ?? "";
    if (!token) return null;
    return { url: url.toString(), token };
  }
  const instance = readInstanceFile();
  if (!instance) return null;
  return { url: ENDPOINT_TEMPLATE.replace("{port}", String(instance.port)), token: instance.token };
}

function writeMessage(message: JsonRpcMessage): void {
  process.stdout.write(JSON.stringify(message) + "\n");
}

function toError(id: unknown, message: string): JsonRpcMessage {
  return { jsonrpc: "2.0", id: id ?? null, error: { code: -32000, message } };
}

async function forward(message: JsonRpcMessage): Promise<void> {
  const target = resolveTarget();
  if (!target) {
    writeMessage(toError(message.id, "Inkflow instance not found. Start the app first."));
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(target.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${target.token}`,
      },
      body: JSON.stringify(message),
      signal: controller.signal,
    });
    const contentType = response.headers.get("content-type") ?? "";
    if (response.status === 202 || response.status === 204) return;
    if (!response.ok) {
      log(`MCP endpoint returned ${response.status}`);
      return;
    }
    if (contentType.includes("text/event-stream")) {
      const text = await response.text();
      for (const line of text.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        try {
          const parsed = JSON.parse(data) as JsonRpcMessage;
          writeMessage(parsed);
        } catch {
          continue;
        }
      }
      return;
    }
    const text = await response.text();
    const parsed = JSON.parse(text) as JsonRpcMessage;
    writeMessage(parsed);
  } catch (error) {
    log("MCP bridge error:", error instanceof Error ? error.message : String(error));
    writeMessage(toError(message.id, "Inkflow instance not reachable."));
  } finally {
    clearTimeout(timeout);
  }
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(trimmed) as JsonRpcMessage;
    } catch {
      return;
    }
    if (!message || typeof message !== "object") return;
    if (message.method) {
      void forward(message);
    } else if (message.id !== undefined) {
      // Response to a request we forwarded; echo it back to the client.
      writeMessage(message);
    }
  });
  rl.on("close", () => {
    process.exit(0);
  });
}

void main();
