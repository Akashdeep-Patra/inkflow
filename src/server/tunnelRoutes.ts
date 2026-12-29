import { Hono, type Context } from "hono";
import { isOriginAllowed } from "./domains";
import {
  normalizeTunnelProvider,
  originOfRequest,
  TUNNEL_PROVIDER_NAMES,
  type TunnelManager,
  type TunnelProvider,
} from "./tunnel";

function sameOrigin(request: Request, domains: string[]): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return isOriginAllowed(origin, new URL(request.url).host, domains);
  } catch {
    return false;
  }
}

/** Control the local share tunnel over HTTP. The browser UI and MCP use these. */
export function tunnelRoutes(tunnel: TunnelManager, domains: string[] = []) {
  const app = new Hono();

  const tunnelControlBlocked = (c: Context): Response | null => {
    if (!tunnel.isTunnelHost(c.req.header("host"))) return null;
    return c.json({ error: "Tunnel control is only available on this machine." }, 403);
  };

  app.get("/api/tunnel", (c) => tunnelControlBlocked(c) ?? c.json(tunnel.info()));

  app.post("/api/tunnel", async (c) => {
    const blocked = tunnelControlBlocked(c);
    if (blocked) return blocked;
    if (!sameOrigin(c.req.raw, domains))
      return c.json({ error: "Cross-origin request refused." }, 403);
    const body = (await c.req.json().catch(() => null)) as { provider?: string } | null;
    let provider: TunnelProvider | undefined;
    if (body?.provider !== undefined) {
      const normalized = normalizeTunnelProvider(String(body.provider));
      if (!normalized) {
        return c.json(
          { error: `Unknown tunnel provider. Use one of: ${TUNNEL_PROVIDER_NAMES.join(", ")}.` },
          400,
        );
      }
      provider = normalized;
    }
    try {
      const info = await tunnel.start(provider, originOfRequest(c.req.raw));
      return c.json(info);
    } catch (error) {
      return c.json(
        {
          error: error instanceof Error ? error.message : "Could not start the share tunnel.",
          tunnel: tunnel.info(),
        },
        503,
      );
    }
  });

  const stop = async (c: Context) => {
    const blocked = tunnelControlBlocked(c);
    if (blocked) return blocked;
    if (!sameOrigin(c.req.raw, domains))
      return c.json({ error: "Cross-origin request refused." }, 403);
    return c.json(await tunnel.stop());
  };
  app.delete("/api/tunnel", stop);
  app.post("/api/tunnel/stop", stop);

  return app;
}
