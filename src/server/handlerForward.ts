import type { IncomingMessage, ServerResponse } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { embeddedServerEntry } from "./embedded";

/** A request handler from a built bundle or the API app. */
export type FetchHandler = {
  fetch: (request: Request) => Promise<Response> | Response;
};

/**
 * Load the TanStack Start page handler. A compiled binary carries the page
 * bundle inside itself and writes it to a temp file so the dynamic import
 * evaluates it outside Bun's bundler. A source run loads dist/server/server.js.
 */
export async function loadPageHandler(distDir: string): Promise<FetchHandler | null> {
  const embedded = embeddedServerEntry();
  if (embedded) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inkflow-pages-"));
    const file = path.join(dir, "server.mjs");
    fs.writeFileSync(file, Buffer.from(await Bun.file(embedded).arrayBuffer()));
    const mod = (await import(pathToFileURL(file).href)) as { default?: FetchHandler };
    return mod.default && typeof mod.default.fetch === "function" ? mod.default : null;
  }
  const serverFile = path.join(distDir, "server", "server.js");
  if (!fs.existsSync(serverFile)) return null;
  const mod = (await import(pathToFileURL(serverFile).href)) as { default?: FetchHandler };
  return mod.default && typeof mod.default.fetch === "function" ? mod.default : null;
}

/** Forward one Node HTTP request to a fetch handler and write its reply. */
export async function forwardToHandler(
  req: IncomingMessage,
  res: ServerResponse,
  handler: FetchHandler,
): Promise<void> {
  const host = req.headers.host ?? "127.0.0.1";
  const url = new URL(req.url ?? "/", `http://${host}`);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }

  let body: BodyInit | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    body = Buffer.concat(chunks);
  }

  const request = new Request(url, { method: req.method, headers, body });
  const response = await handler.fetch(request);
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === "transfer-encoding") return;
    res.setHeader(key, value);
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  res.end(buffer);
}
