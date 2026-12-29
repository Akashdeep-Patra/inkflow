import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { defaultHostsPath, removeHostsRouting, writeHostsFile, ROUTING_MARKER } from "./hosts";

export interface UninstallOptions {
  home?: string;
  platform?: NodeJS.Platform;
  /** Run a system command. Errors are ignored by the caller. */
  run?: (command: string, args: string[]) => void;
  isAlive?: (pid: number) => boolean;
  kill?: (pid: number, signal: NodeJS.Signals) => void;
  sleep?: (ms: number) => Promise<void>;
  hostsPath?: string;
  resolverDir?: string;
  logDir?: string;
  /** Current process id, so an uninstall never stops itself. */
  selfPid?: number;
}

export interface UninstallResult {
  removed: string[];
  warnings: string[];
}

const LABEL = "com.inkflow";
const DEFAULT_DOMAINS = ["inkflow.com", "inkflow.app", "inflow.com", "inflow.app"];

function defaultRun(command: string, args: string[]): void {
  execFileSync(command, args, { stdio: "ignore" });
}

function pidFromJson(file: string): number | null {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: unknown };
    return typeof data?.pid === "number" && Number.isInteger(data.pid) ? data.pid : null;
  } catch {
    return null;
  }
}

function defaultIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Remove lines we own from the hosts file. Other lines stay untouched. */
function removeHostsEntry(hostsPath: string, platform: NodeJS.Platform, warnings: string[]): boolean {
  let raw: string;
  try {
    raw = fs.readFileSync(hostsPath, "utf8");
  } catch {
    return false;
  }
  if (!raw.includes(ROUTING_MARKER)) return false;
  const next = removeHostsRouting(raw);
  const result = writeHostsFile(hostsPath, next, platform);
  if (!result.updated) {
    if (result.error) warnings.push(`Could not update ${hostsPath}: ${result.error}`);
    return false;
  }
  return true;
}

/** Remove resolver files that Inkflow wrote. Files without our marker stay. */
function removeResolverEntries(resolverDir: string, warnings: string[]): string[] {
  const removed: string[] = [];
  for (const domain of DEFAULT_DOMAINS) {
    const file = path.join(resolverDir, domain);
    try {
      if (!fs.existsSync(file)) continue;
      const text = fs.readFileSync(file, "utf8");
      if (!text.includes(ROUTING_MARKER)) continue;
      fs.rmSync(file, { force: true });
      removed.push(file);
    } catch (error) {
      warnings.push(
        `Could not remove ${file} (${error instanceof Error ? error.message : String(error)}). Remove it by hand if Inkflow created it.`,
      );
    }
  }
  return removed;
}

/**
 * Remove the Inkflow login service, local routing entries, and runtime state.
 * User scenes stay in browser storage. Installed binaries are left to the
 * package manager, except when the caller removes them separately.
 */
export async function uninstallInkflow(options: UninstallOptions = {}): Promise<UninstallResult> {
  const home = options.home ?? os.homedir();
  const platform = options.platform ?? process.platform;
  const run = options.run ?? defaultRun;
  const isAlive = options.isAlive ?? defaultIsAlive;
  const kill = options.kill ?? ((pid, signal) => process.kill(pid, signal));
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const hostsPath = options.hostsPath ?? defaultHostsPath(platform);
  const resolverDir = options.resolverDir ?? "/etc/resolver";
  const logDir = options.logDir ?? os.tmpdir();
  const selfPid = options.selfPid ?? process.pid;
  const stateDir = path.join(home, ".inkflow");
  const removed: string[] = [];
  const warnings: string[] = [];

  const removeFile = (file: string) => {
    try {
      if (!fs.existsSync(file)) return;
      fs.rmSync(file, { force: true });
      removed.push(file);
    } catch (error) {
      warnings.push(`Could not remove ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const tryRun = (command: string, args: string[]) => {
    try {
      run(command, args);
      return true;
    } catch {
      return false;
    }
  };

  // Stop the daemon and its server child before removing service files.
  const pids = new Set<number>();
  for (const file of [path.join(stateDir, "daemon.json"), path.join(stateDir, "instance.json")]) {
    const pid = pidFromJson(file);
    if (pid && pid !== selfPid) pids.add(pid);
  }
  for (const pid of pids) {
    if (!isAlive(pid)) continue;
    try {
      kill(pid, "SIGTERM");
    } catch {
      // The process may have exited between the check and the signal.
    }
    for (let i = 0; i < 20; i++) {
      await sleep(100);
      if (!isAlive(pid)) break;
    }
    if (isAlive(pid)) {
      try {
        kill(pid, "SIGKILL");
      } catch {}
    }
  }

  if (platform === "darwin") {
    const plist = path.join(home, "Library/LaunchAgents", `${LABEL}.plist`);
    tryRun("launchctl", ["bootout", `gui/${process.getuid?.() ?? 501}/${LABEL}`]);
    tryRun("launchctl", ["unload", "-w", plist]);
    removeFile(plist);
  } else if (platform === "linux") {
    const unit = path.join(home, ".config/systemd/user/inkflow.service");
    tryRun("systemctl", ["--user", "disable", "--now", "inkflow.service"]);
    removeFile(unit);
    tryRun("systemctl", ["--user", "daemon-reload"]);
  } else if (platform === "win32") {
    const dir = path.join(home, "AppData", "Roaming", "inkflow");
    removeFile(path.join(dir, "inkflow-daemon.cmd"));
    removeFile(path.join(dir, "inkflow-daemon.vbs"));
    const startupDir = path.join(
      home,
      "AppData",
      "Roaming",
      "Microsoft",
      "Windows",
      "Start Menu",
      "Programs",
      "Startup",
    );
    removeFile(path.join(startupDir, "inkflow-daemon.vbs"));
    try {
      if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
    } catch {}
  }

  // Routing entries written by installation, when present.
  if (removeHostsEntry(hostsPath, platform, warnings)) removed.push(hostsPath);
  // /etc/resolver is a macOS feature.
  if (platform !== "win32") removed.push(...removeResolverEntries(resolverDir, warnings));

  // Runtime state and logs created by the daemon.
  for (const name of ["daemon.json", "instance.json", "known_hosts"]) {
    removeFile(path.join(stateDir, name));
  }
  try {
    if (fs.existsSync(stateDir) && fs.readdirSync(stateDir).length === 0) {
      fs.rmdirSync(stateDir);
      removed.push(stateDir);
    }
  } catch {}
  for (const name of ["inkflow-daemon.log", "inkflow-daemon.err"]) {
    removeFile(path.join(logDir, name));
  }

  return { removed, warnings };
}
