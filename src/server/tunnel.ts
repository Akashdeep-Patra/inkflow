import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hostnameFromHost, isLoopbackHostname } from "./domains";

/**
 * Share tunnels expose the local Inkflow server to other machines. The host
 * machine stays the server: guests load the app and the live session from the
 * tunnel URL, which forwards to this process.
 */
export const TUNNEL_PROVIDER_NAMES = [
  "auto",
  "cloudflared",
  "localhostrun",
  "localtunnel",
  "direct",
  "local",
] as const;

export type TunnelProvider = (typeof TUNNEL_PROVIDER_NAMES)[number];
export type ConcreteTunnelProvider = Exclude<TunnelProvider, "auto">;
export type CommandTunnelProvider = "cloudflared" | "localhostrun" | "localtunnel";
export type TunnelStatus = "stopped" | "starting" | "running" | "error";

export type TunnelAvailability = {
  cloudflared: boolean;
  localhostrun: boolean;
  localtunnel: boolean;
  direct: boolean;
  local: boolean;
};

export type TunnelInfo = {
  status: TunnelStatus;
  provider: ConcreteTunnelProvider | null;
  requestedProvider: TunnelProvider;
  publicUrl: string | null;
  localUrl: string;
  error: string | null;
  startedAt: number | null;
  /** Stop the tunnel after this many ms with no active host sharing tab. */
  idleTimeoutMs: number;
  available: TunnelAvailability;
};

export type TunnelManagerOptions = {
  provider?: string;
  port?: number;
  getPort?: () => number;
  host?: string;
  targetHost?: string;
  env?: NodeJS.ProcessEnv;
  startupTimeoutMs?: number;
  /** Stop the tunnel after this many ms when keepAlive() is false. */
  idleTimeoutMs?: number;
  /** Return true while a host browser tab is actively sharing a live session. */
  keepAlive?: () => boolean;
  lanAddress?: () => string | null;
  spawnImpl?: typeof spawn;
};

type CommandSpec = { command: string; prefixArgs: string[] };

const URL_PATTERNS: Record<CommandTunnelProvider, RegExp> = {
  cloudflared: /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i,
  localhostrun: /https:\/\/[a-z0-9][a-z0-9.-]*\.lhr\.life\b/i,
  localtunnel: /https:\/\/[a-z0-9-]+\.loca\.lt\b/i,
};

export function normalizeTunnelProvider(raw: string | undefined | null): TunnelProvider | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (value === "lan" || value === "ip" || value === "network") return "direct";
  if (value === "loopback" || value === "same-machine") return "local";
  if (value === "ssh" || value === "localhost.run" || value === "lhr") return "localhostrun";
  return (TUNNEL_PROVIDER_NAMES as readonly string[]).includes(value)
    ? (value as TunnelProvider)
    : null;
}

function executableFile(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (process.platform !== "win32") fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Find a command on PATH and in the usual install locations for a GUI app. */
export function findExecutable(command: string, env: NodeJS.ProcessEnv = process.env): string | null {
  if (command.includes(path.sep) || path.isAbsolute(command)) {
    return executableFile(command) ? command : null;
  }
  const exts =
    process.platform === "win32"
      ? (env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
      : [""];
  const dirs = (env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const home = env.HOME || env.USERPROFILE || os.homedir();
  if (process.platform === "win32") {
    dirs.push(
      path.join(env.SystemRoot ?? "C:\\Windows", "System32", "OpenSSH"),
      path.join(env.ProgramFiles ?? "C:\\Program Files", "cloudflared"),
      path.join(env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"), "Microsoft", "WindowsApps"),
    );
  } else {
    dirs.push(
      "/opt/homebrew/bin",
      "/usr/local/bin",
      path.join(home, ".local", "bin"),
      path.join(home, ".bun", "bin"),
    );
  }
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, command + ext);
      if (executableFile(candidate)) return candidate;
    }
  }
  return null;
}

/** First usable non-loopback IPv4 address, preferring private LAN ranges. */
export function lanIPv4Address(): string | null {
  let best: { address: string; score: number } | null = null;
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family !== "IPv4" || item.internal) continue;
      if (item.address.startsWith("169.254.")) continue;
      const score = item.address.startsWith("192.168.")
        ? 4
        : item.address.startsWith("10.")
          ? 3
          : /^172\.(1[6-9]|2\d|3[01])\./.test(item.address)
            ? 2
            : 1;
      if (!best || score > best.score) best = { address: item.address, score };
    }
  }
  return best?.address ?? null;
}

export function isLoopbackBindHost(host: string | undefined): boolean {
  const value = (host ?? "127.0.0.1").trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    value === "localhost" ||
    value === "::1" ||
    value === "0:0:0:0:0:0:0:1" ||
    value.startsWith("127.")
  );
}

export function originOfRequest(request: Request): string {
  const origin = request.headers.get("origin");
  if (origin && origin !== "null") return origin.replace(/\/+$/, "");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwarded || (new URL(request.url).protocol === "https:" ? "https" : "http");
  return `${proto}://${host}`;
}

export function tunnelUrlFromOutput(
  provider: ConcreteTunnelProvider,
  output: string,
): string | null {
  if (provider === "direct" || provider === "local") return null;
  const match = output.match(URL_PATTERNS[provider]);
  return match ? match[0].replace(/[.,;)]+$/, "") : null;
}

function findProviderCommand(
  provider: CommandTunnelProvider,
  env: NodeJS.ProcessEnv,
): CommandSpec | null {
  if (provider === "cloudflared") {
    const explicit = env.INKFLOW_CLOUDFLARED?.trim();
    if (explicit) return executableFile(explicit) ? { command: explicit, prefixArgs: [] } : null;
    const bin = findExecutable("cloudflared", env);
    return bin ? { command: bin, prefixArgs: [] } : null;
  }
  if (provider === "localhostrun") {
    const explicit = env.INKFLOW_SSH?.trim();
    if (explicit) return executableFile(explicit) ? { command: explicit, prefixArgs: [] } : null;
    const bin = findExecutable("ssh", env);
    return bin ? { command: bin, prefixArgs: [] } : null;
  }
  const explicit = env.INKFLOW_LOCALTUNNEL?.trim();
  if (explicit) return executableFile(explicit) ? { command: explicit, prefixArgs: [] } : null;
  const direct = findExecutable("localtunnel", env);
  if (direct) return { command: direct, prefixArgs: [] };
  const npx = findExecutable("npx", env);
  if (npx) return { command: npx, prefixArgs: ["--yes", "localtunnel"] };
  const bunx = findExecutable("bunx", env);
  if (bunx) return { command: bunx, prefixArgs: ["localtunnel"] };
  return null;
}

function formatHost(address: string): string {
  const value = address.trim().replace(/^\[|\]$/g, "");
  return value.includes(":") ? `[${value}]` : value;
}

function envHome(env: NodeJS.ProcessEnv): string {
  return env.HOME || env.USERPROFILE || os.homedir();
}

/** Only pass what a tunnel binary needs. Never pass Inkflow tokens or secrets. */
function tunnelChildEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const allowed = [
    "PATH",
    "PATHEXT",
    "HOME",
    "USERPROFILE",
    "SystemRoot",
    "SystemDrive",
    "COMSPEC",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "SSH_AUTH_SOCK",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "no_proxy",
  ];
  const out: NodeJS.ProcessEnv = {};
  for (const key of allowed) {
    if (env[key] !== undefined) out[key] = env[key];
  }
  return out;
}

function directLanUrl(host: string, port: number, address: string | null): string {
  if (isLoopbackBindHost(host)) {
    throw new Error(
      "The server listens on loopback only. Start Inkflow with --host 0.0.0.0 to share a LAN URL, or use cloudflared for a public URL.",
    );
  }
  const value = host.trim().replace(/^\[|\]$/g, "");
  const wildcard = value === "0.0.0.0" || value === "::";
  const resolved = wildcard ? address : value;
  if (!resolved) {
    throw new Error("No local network IPv4 address was found for the direct tunnel.");
  }
  return `http://${formatHost(resolved)}:${port}`;
}

function tailOf(output: string): string {
  const clean = output.trim().replace(/\s+/g, " ");
  return clean ? ` Recent output: ${clean.slice(-400)}` : "";
}

function missingProviderMessage(provider: TunnelProvider): string {
  if (provider === "cloudflared") {
    return "cloudflared is not installed. Install it with `brew install cloudflared` (macOS), `winget install Cloudflare.cloudflared` (Windows), or from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/.";
  }
  if (provider === "localhostrun") {
    return "OpenSSH (ssh) is not installed. It is needed for the localhost.run tunnel provider.";
  }
  if (provider === "localtunnel") {
    return "localtunnel is not installed. Install it with `npm install -g localtunnel` or make npx available.";
  }
  if (provider === "direct") {
    return "A direct LAN URL needs a non-loopback server address. Start Inkflow with --host 0.0.0.0.";
  }
  return "No share tunnel provider is available. Install cloudflared (`brew install cloudflared`) for a public URL, or start Inkflow with --host 0.0.0.0 and set INKFLOW_TUNNEL_PROVIDER=direct for a LAN URL.";
}

export class TunnelManager {
  private readonly defaultProvider: TunnelProvider;
  private readonly host: string;
  private readonly targetHost: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly startupTimeoutMs: number;
  private readonly idleTimeoutMs: number;
  private readonly keepAlive?: () => boolean;
  private readonly lanAddress: () => string | null;
  private readonly spawnImpl: typeof spawn;
  private readonly fallbackPort: number;
  private readonly getPort: () => number;
  private fallbackOrigin = "";
  private status: TunnelStatus = "stopped";
  private provider: ConcreteTunnelProvider | null = null;
  private publicUrl: string | null = null;
  private error: string | null = null;
  private startedAt: number | null = null;
  private child: ChildProcess | null = null;
  private starting: Promise<TunnelInfo> | null = null;
  private cancelStart: (() => void) | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;

  constructor(options: TunnelManagerOptions = {}) {
    this.env = options.env ?? process.env;
    this.defaultProvider =
      normalizeTunnelProvider(options.provider ?? this.env.INKFLOW_TUNNEL_PROVIDER) ?? "auto";
    this.fallbackPort = options.port ?? 47821;
    this.getPort = options.getPort ?? (() => this.fallbackPort);
    this.host = options.host ?? "127.0.0.1";
    this.targetHost = options.targetHost ?? (isLoopbackBindHost(this.host) ? "127.0.0.1" : this.host);
    const timeout = Number(this.env.INKFLOW_TUNNEL_TIMEOUT_MS ?? options.startupTimeoutMs ?? 45_000);
    this.startupTimeoutMs = Number.isFinite(timeout) && timeout > 0 ? timeout : 45_000;
    const idle = Number(options.idleTimeoutMs ?? this.env.INKFLOW_TUNNEL_IDLE_MS ?? 30_000);
    this.idleTimeoutMs = Number.isFinite(idle) && idle > 0 ? idle : 30_000;
    this.keepAlive = options.keepAlive;
    this.lanAddress = options.lanAddress ?? lanIPv4Address;
    this.spawnImpl = options.spawnImpl ?? spawn;
  }

  info(): TunnelInfo {
    return {
      status: this.status,
      provider: this.provider,
      requestedProvider: this.defaultProvider,
      publicUrl: this.publicUrl,
      localUrl: `http://${formatHost(this.targetHost)}:${this.port()}`,
      error: this.error,
      startedAt: this.startedAt,
      idleTimeoutMs: this.idleTimeoutMs,
      available: this.available(),
    };
  }

  /** True when a Host header comes from the public tunnel, not this machine. */
  isTunnelHost(hostHeader: string | undefined | null): boolean {
    if (!hostHeader) return false;
    const tunnelHost = this.allowedHostnames()[0];
    if (!tunnelHost) return false;
    const host = hostnameFromHost(hostHeader);
    if (!host || host !== tunnelHost) return false;
    return !isLoopbackHostname(host);
  }

  isRunning(): boolean {
    return this.status === "running" && this.publicUrl !== null;
  }

  /** Hostnames the tunnel uses; the HTTP and agent servers allow these Host headers. */
  allowedHostnames(): string[] {
    if (!this.publicUrl) return [];
    try {
      return [new URL(this.publicUrl).hostname.toLowerCase()];
    } catch {
      return [];
    }
  }

  private port(): number {
    const value = this.getPort();
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : this.fallbackPort;
  }

  private available(): TunnelAvailability {
    return {
      cloudflared: !!findProviderCommand("cloudflared", this.env),
      localhostrun: !!findProviderCommand("localhostrun", this.env),
      localtunnel: !!findProviderCommand("localtunnel", this.env),
      direct:
        !isLoopbackBindHost(this.host) &&
        (this.host.trim() !== "0.0.0.0" && this.host.trim() !== "::"
          ? true
          : this.lanAddress() !== null),
      local: true,
    };
  }

  async start(provider?: TunnelProvider, fallbackOrigin?: string): Promise<TunnelInfo> {
    if (fallbackOrigin) this.fallbackOrigin = fallbackOrigin;
    if (this.starting) await this.starting.catch(() => undefined);
    const wanted = normalizeTunnelProvider(provider ?? this.defaultProvider);
    if (!wanted) {
      throw new Error(
        `Unknown tunnel provider: ${String(provider)}. Use one of ${TUNNEL_PROVIDER_NAMES.join(", ")}.`,
      );
    }
    if (this.status === "running" && (wanted === "auto" || wanted === this.provider)) {
      return this.info();
    }
    const task = this.startInternal(wanted);
    this.starting = task;
    try {
      return await task;
    } finally {
      if (this.starting === task) this.starting = null;
    }
  }

  /** Start a tunnel if needed. */
  async ensure(fallbackOrigin?: string, provider?: TunnelProvider): Promise<TunnelInfo> {
    return this.start(provider, fallbackOrigin);
  }

  async stop(): Promise<TunnelInfo> {
    this.generation += 1;
    if (this.starting) {
      this.cancelStart?.();
      await this.starting.catch(() => undefined);
    }
    await this.stopInternal();
    this.error = null;
    return this.info();
  }

  private async startInternal(wanted: TunnelProvider): Promise<TunnelInfo> {
    await this.stopInternal();
    const generation = ++this.generation;
    this.error = null;
    const candidates = this.candidatesFor(wanted);
    if (!candidates.length) {
      const message = missingProviderMessage(wanted);
      this.status = "error";
      this.error = message;
      throw new Error(message);
    }
    let lastError: Error | null = null;
    for (const candidate of candidates) {
      try {
        await this.startProvider(candidate);
        this.armIdleWatch();
        return this.info();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        await this.stopInternal();
        if (generation !== this.generation) throw new Error("Tunnel start was cancelled.");
      }
    }
    const error = lastError ?? new Error(missingProviderMessage(wanted));
    this.status = "error";
    this.provider = null;
    this.publicUrl = null;
    this.startedAt = null;
    this.error = error.message;
    throw error;
  }

  private candidatesFor(wanted: TunnelProvider): ConcreteTunnelProvider[] {
    if (wanted !== "auto") return [wanted];
    const available = this.available();
    const list: ConcreteTunnelProvider[] = [];
    if (available.cloudflared) list.push("cloudflared");
    if (available.localhostrun) list.push("localhostrun");
    if (available.direct) list.push("direct");
    return list;
  }

  private async startProvider(provider: ConcreteTunnelProvider): Promise<void> {
    this.error = null;
    if (provider === "local") {
      const base = (this.fallbackOrigin || `http://127.0.0.1:${this.port()}`).replace(/\/+$/, "");
      this.provider = "local";
      this.publicUrl = base;
      this.status = "running";
      this.startedAt = Date.now();
      return;
    }
    if (provider === "direct") {
      const url = directLanUrl(this.host, this.port(), this.lanAddress());
      this.provider = "direct";
      this.publicUrl = url;
      this.status = "running";
      this.startedAt = Date.now();
      return;
    }
    const spec = findProviderCommand(provider, this.env);
    if (!spec) throw new Error(missingProviderMessage(provider));
    const url = await this.launchCommand(provider, spec);
    await this.verifyPublicUrl(url);
  }

  /** Check that the public URL actually reaches this server before using it. */
  private async verifyPublicUrl(url: string): Promise<void> {
    const flag = this.env.INKFLOW_TUNNEL_VERIFY;
    if (flag === "0" || flag === "false") return;
    const configured = Number(this.env.INKFLOW_TUNNEL_VERIFY_MS ?? 8000);
    const windowMs = Number.isFinite(configured) && configured > 0 ? configured : 8000;
    const deadline = Date.now() + windowMs;
    let lastError = "no response";
    while (Date.now() < deadline) {
      try {
        const response = await fetch(`${url}/`, {
          redirect: "manual",
          signal: AbortSignal.timeout(3000),
        });
        if (response.status < 400) return;
        lastError = `HTTP ${response.status}`;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`The tunnel URL ${url} was not reachable from this machine (${lastError}).`);
  }

  private launchCommand(provider: CommandTunnelProvider, spec: CommandSpec): Promise<string> {
    const port = this.port();
    const target = `http://${formatHost(this.targetHost)}:${port}`;
    const args = [...spec.prefixArgs];
    if (provider === "cloudflared") {
      args.push("tunnel", "--no-autoupdate", "--url", target);
    } else if (provider === "localhostrun") {
      const home = envHome(this.env);
      const knownHosts = path.join(home, ".inkflow", "known_hosts");
      try {
        fs.mkdirSync(path.dirname(knownHosts), { recursive: true });
      } catch {
        /* ssh can still run with an unreadable known_hosts path */
      }
      args.push(
        "-T",
        "-o",
        "StrictHostKeyChecking=accept-new",
        "-o",
        `UserKnownHostsFile="${knownHosts}"`,
        "-o",
        "ServerAliveInterval=30",
        "-o",
        "ExitOnForwardFailure=yes",
        "-o",
        "ConnectTimeout=20",
        "-o",
        "BatchMode=yes",
        "-R",
        `80:${formatHost(this.targetHost)}:${port}`,
        this.env.INKFLOW_LOCALHOSTRUN_HOST?.trim() || "nokey@localhost.run",
      );
    } else {
      args.push("--port", String(port));
    }
    const env = tunnelChildEnv(this.env);

    this.status = "starting";
    this.provider = provider;
    this.publicUrl = null;
    this.error = null;
    this.startedAt = null;

    return new Promise<string>((resolve, reject) => {
      let settled = false;
      let output = "";
      let timer: ReturnType<typeof setTimeout> | null = null;
      let cancel: (() => void) | null = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        if (this.cancelStart === cancel) this.cancelStart = null;
      };
      let child: ChildProcess | null = null;
      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (child && this.child === child) this.child = null;
        try {
          if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        } catch {
          /* already gone */
        }
        reject(error);
      };
      cancel = () => fail(new Error("Tunnel start was cancelled."));
      this.cancelStart = cancel;

      try {
        child = this.spawnImpl(spec.command, args, {
          stdio: ["ignore", "pipe", "pipe"],
          env,
        });
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      this.child = child;

      const onOutput = (chunk: Buffer | string) => {
        output = (output + String(chunk)).slice(-16_000);
        if (settled) return;
        const found = tunnelUrlFromOutput(provider, output);
        if (!found) return;
        settled = true;
        cleanup();
        this.status = "running";
        this.provider = provider;
        this.publicUrl = found;
        this.error = null;
        this.startedAt = Date.now();
        resolve(found);
      };
      child.stdout?.on("data", onOutput);
      child.stderr?.on("data", onOutput);

      child.once("error", (error) => {
        if (!settled) {
          fail(new Error(`Could not start ${provider}: ${error.message}`));
          return;
        }
        if (this.child === child) {
          this.child = null;
          this.status = "error";
          this.publicUrl = null;
          this.error = `${provider} tunnel error: ${error.message}`;
        }
      });

      child.once("exit", (code, signal) => {
        const wasCurrent = this.child === child;
        if (wasCurrent) this.child = null;
        if (!settled) {
          fail(
            new Error(
              `${provider} stopped before it printed a URL (code ${code ?? "none"}, signal ${signal ?? "none"}).${tailOf(output)}`,
            ),
          );
          return;
        }
        if (wasCurrent) {
          this.status = "error";
          this.provider = provider;
          this.publicUrl = null;
          this.error = `${provider} tunnel process exited (code ${code ?? "none"}, signal ${signal ?? "none"}).`;
        }
      });

      timer = setTimeout(() => {
        fail(new Error(`${provider} did not print a URL in time.${tailOf(output)}`));
      }, this.startupTimeoutMs);
      timer.unref?.();
    });
  }

  private clearIdleWatch(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /** Stop the tunnel when no host browser tab is sharing anymore. */
  private armIdleWatch(): void {
    this.clearIdleWatch();
    if (this.idleTimeoutMs <= 0) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.status !== "running" || !this.publicUrl) return;
      if (this.keepAlive?.()) {
        this.armIdleWatch();
        return;
      }
      void this.stop().catch(() => undefined);
    }, this.idleTimeoutMs);
    this.idleTimer.unref?.();
  }

  private async stopInternal(): Promise<void> {
    this.clearIdleWatch();
    const child = this.child;
    this.child = null;
    if (child) {
      try {
        child.kill("SIGTERM");
      } catch {
        /* already gone */
      }
      await new Promise<void>((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) {
          resolve();
          return;
        }
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            /* already gone */
          }
          finish();
        }, 3000);
        timer.unref?.();
        child.once("exit", finish);
        child.once("error", finish);
      });
    }
    this.provider = null;
    this.publicUrl = null;
    this.startedAt = null;
    this.status = "stopped";
  }
}
