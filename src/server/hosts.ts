import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const HOSTS_START = "# inkflow-routing-start";
export const HOSTS_END = "# inkflow-routing-end";
export const ROUTING_MARKER = "# inkflow";

/** Hostnames we add for each domain: the domain, www, and app. */
export function routedHostnames(domains: readonly string[]): string[] {
  const names: string[] = [];
  for (const raw of domains) {
    const domain = raw.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
    if (!domain || !/^[a-z0-9.-]+$/.test(domain) || !domain.includes(".")) continue;
    for (const prefix of ["", "www.", "app."]) {
      const name = prefix + domain;
      if (!names.includes(name)) names.push(name);
    }
  }
  return names;
}

export function hostsRoutingBlock(domains: readonly string[]): string {
  const lines = [HOSTS_START];
  for (const raw of domains) {
    const domain = raw.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
    const names = routedHostnames([domain]);
    if (!names.length) continue;
    lines.push(`127.0.0.1 ${names.join(" ")} ${ROUTING_MARKER}`);
  }
  lines.push(HOSTS_END);
  return lines.join("\n") + "\n";
}

/** Remove lines and blocks that Inkflow added. Other hosts lines stay. */
export function removeHostsRouting(raw: string): string {
  const lines = raw.split(/\r?\n/);
  const kept: string[] = [];
  let inBlock = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === HOSTS_START) {
      inBlock = true;
      continue;
    }
    if (trimmed === HOSTS_END) {
      inBlock = false;
      continue;
    }
    if (inBlock) continue;
    if (line.includes(ROUTING_MARKER)) continue;
    kept.push(line);
  }
  // Collapse the extra blank line left by a removed block.
  let next = kept.join("\n");
  next = next.replace(/\n{3,}/g, "\n\n");
  if (next.trim().length === 0) return "";
  return next.endsWith("\n") ? next : next + "\n";
}

/** Remove any old Inkflow block, then add one block for the domain list. */
export function applyHostsRouting(raw: string, domains: readonly string[]): string {
  const base = removeHostsRouting(raw);
  const block = hostsRoutingBlock(domains);
  if (!block.split("\n").some((line) => line.startsWith("127.0.0.1 "))) return base;
  return base + (base.length && !base.endsWith("\n") ? "\n" : "") + block;
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

export interface WriteHostsResult {
  updated: boolean;
  elevated: boolean;
  error?: string;
}

/**
 * Write the hosts file. If the file needs admin rights, prompt for them with
 * the normal system tool (osascript on macOS, sudo on Linux).
 */
export function writeHostsFile(
  file: string,
  content: string,
  platform: NodeJS.Platform = process.platform,
): WriteHostsResult {
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  if (current === content) return { updated: false, elevated: false };

  try {
    fs.writeFileSync(file, content);
    return { updated: true, elevated: false };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code !== "EACCES" && code !== "EPERM" && code !== "EROFS") {
      return { updated: false, elevated: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  const temp = path.join(os.tmpdir(), `inkflow-hosts-${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(temp, content, { mode: 0o644 });

    if (platform === "darwin") {
      const script = `do shell script "/bin/cp ${shellQuote(temp)} ${shellQuote(file)}" with administrator privileges`;
      const result = spawnSync("osascript", ["-e", script], { encoding: "utf8" });
      if (result.status === 0) return { updated: true, elevated: true };
      return {
        updated: false,
        elevated: false,
        error: (result.stderr || "Admin approval was cancelled or failed.").trim(),
      };
    }

    if (platform === "linux") {
      const result = spawnSync("sudo", ["cp", temp, file], { stdio: "inherit" });
      if (result.status === 0) return { updated: true, elevated: true };
      return {
        updated: false,
        elevated: false,
        error: "Could not update the hosts file with sudo. Add the Inkflow block by hand.",
      };
    }

    if (platform === "win32") {
      const ps = (value: string) => "'" + value.replace(/'/g, "''") + "'";
      const scriptFile = temp + ".ps1";
      try {
        fs.writeFileSync(
          scriptFile,
          `Copy-Item -LiteralPath ${ps(temp)} -Destination ${ps(file)} -Force\n`,
          "utf8",
        );
        const command =
          `$p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru ` +
          `-ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',${ps(scriptFile)}; exit $p.ExitCode`;
        const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", command], { encoding: "utf8" });
        if (result.status === 0) return { updated: true, elevated: true };
        return {
          updated: false,
          elevated: false,
          error: (result.stderr || "Admin approval was cancelled or failed.").trim(),
        };
      } finally {
        try {
          fs.rmSync(scriptFile, { force: true });
        } catch {}
      }
    }

    return {
      updated: false,
      elevated: false,
      error: `Could not write ${file}. Run the command as administrator, or add the Inkflow block by hand.`,
    };
  } catch (error) {
    return { updated: false, elevated: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    try {
      fs.rmSync(temp, { force: true });
    } catch {}
  }
}

export function defaultHostsPath(platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") {
    const root = process.env.SystemRoot ?? "C:\\Windows";
    return path.join(root, "System32", "drivers", "etc", "hosts");
  }
  return "/etc/hosts";
}
