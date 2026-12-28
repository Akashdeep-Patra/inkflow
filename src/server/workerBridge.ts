import type { IncomingMessage, ServerResponse } from "node:http";
import fs from "node:fs";
import path from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

export type WorkerBridge = {
  fetch: (req: Request) => Promise<Response>;
  dispose: () => Promise<void>;
};

export type WorkerBridgeOptions = {
  workerDir: string;
  compatibilityDate?: string;
};

export function createWorkerBridge(options: WorkerBridgeOptions): WorkerBridge | null {
  const scriptPath = path.join(options.workerDir, "server", "index.js");
  if (!fs.existsSync(scriptPath)) return null;

  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath,
      compatibilityDate: options.compatibilityDate ?? "2026-11-11",
      durableObjects: { SESSIONS: "CollabSession" },
      vars: { ALLOW_OPEN_ACCESS: "1" },
    }),
  );

  let baseUrl: Promise<URL> | null = null;
  const getBaseUrl = () => {
    if (!baseUrl) baseUrl = mf.ready;
    return baseUrl;
  };

  return {
    async fetch(req: Request) {
      const base = await getBaseUrl();
      const url = new URL(req.url);
      const target = new URL(url.pathname + url.search, base);
      const init: any = {
        method: req.method,
        headers: req.headers,
        body: req.body ?? undefined,
      };
      if (req.body) init.duplex = "half";
      const response = await (mf.dispatchFetch as any)(target.toString(), init);
      return response as Response;
    },
    async dispose() {
      await mf.dispose();
    },
  };
}

export async function forwardToWorker(
  req: IncomingMessage,
  res: ServerResponse,
  bridge: WorkerBridge,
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
  const response = await bridge.fetch(request);
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === "transfer-encoding") return;
    res.setHeader(key, value);
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  res.end(buffer);
}
