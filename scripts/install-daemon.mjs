import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { applyHostsRouting, defaultHostsPath, writeHostsFile } from "../src/server/hosts.ts";
import { parseDomains } from "../src/server/domains.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(root, "src", "server", "cli.ts");

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function findInDir(dir, command) {
  if (!dir) return null;
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";") : [""];
  for (const ext of exts) {
    const candidate = path.join(dir, command + ext);
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

function findOnPath(command) {
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    const found = findInDir(dir, command);
    if (found) return found;
  }
  if (process.platform === "darwin" || process.platform === "linux") {
    const home = os.homedir();
    for (const dir of ["/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".local/bin"), path.join(home, ".bun/bin")]) {
      const found = findInDir(dir, command);
      if (found) return found;
    }
  }
  try {
    const { stdout } = execFileSync(process.platform === "win32" ? "cmd" : "which", process.platform === "win32" ? ["/c", `where ${command}`] : [command], { encoding: "utf8" });
    const found = stdout.trim().split("\n")[0];
    if (found) return found.trim();
  } catch {}
  return null;
}

function argValue(name) {
  const index = process.argv.indexOf(name);
  if (index !== -1 && index + 1 < process.argv.length) return process.argv[index + 1];
  return undefined;
}

const installDomains = parseDomains(argValue("--domains"));
const skipHosts = process.argv.includes("--no-hosts");

// Prefer the installed binary. Fall back to the running Bun plus the source CLI.
const inkflowPath = findOnPath("inkflow");
const command = inkflowPath ? [inkflowPath] : [findOnPath("bun") ?? process.execPath, cliPath];

function installHosts() {
  if (skipHosts) {
    console.log("Skipped hosts file update (--no-hosts).");
    return;
  }
  const hostsPath = defaultHostsPath();
  let raw = "";
  try {
    raw = fs.existsSync(hostsPath) ? fs.readFileSync(hostsPath, "utf8") : "";
  } catch (error) {
    console.warn(`Could not read ${hostsPath}: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const next = applyHostsRouting(raw, installDomains);
  const result = writeHostsFile(hostsPath, next);
  if (!result.updated) {
    console.warn(`Hosts file was not changed: ${result.error ?? "already up to date"}`);
    return;
  }
  console.log(`Updated hosts file: ${hostsPath}${result.elevated ? " (with admin rights)" : ""}`);
}

function daemonArgs() {
  const args = ["--daemon"];
  if (process.argv.includes("--domains")) args.push("--domains", installDomains.join(","));
  return args;
}

function quotedCommand() {
  return [...command, ...daemonArgs()];
}

function escapeXml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function systemdQuote(value) {
  return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

function installMac() {
  const home = os.homedir();
  const label = "com.inkflow";
  const args = quotedCommand().map((arg) => `\t\t<string>${escapeXml(arg)}</string>`).join("\n");
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>Label</key>
\t<string>${label}</string>
\t<key>ProgramArguments</key>
\t<array>
${args}
\t</array>
\t<key>RunAtLoad</key>
\t<true/>
\t<key>KeepAlive</key>
\t<true/>
\t<key>StandardOutPath</key>
\t<string>/tmp/inkflow-daemon.log</string>
\t<key>StandardErrorPath</key>
\t<string>/tmp/inkflow-daemon.err</string>
</dict>
</plist>
`;
  const target = path.join(home, "Library/LaunchAgents", `${label}.plist`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, plist);
  try {
    execFileSync("launchctl", ["load", "-w", target], { stdio: "ignore" });
  } catch (error) {
    console.error("launchctl load failed (the plist is written to " + target + ")");
    console.error(error && error.message ? error.message : String(error));
  }
  console.log(`Installed launchd plist: ${target}`);
}

function installLinux() {
  const home = os.homedir();
  const unitDir = path.join(home, ".config/systemd/user");
  fs.mkdirSync(unitDir, { recursive: true });
  const unit = `[Unit]
Description=inkflow daemon

[Service]
Type=simple
ExecStart=${quotedCommand().map(systemdQuote).join(" ")}
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
`;
  const target = path.join(unitDir, "inkflow.service");
  fs.writeFileSync(target, unit);
  try {
    execFileSync("systemctl", ["--user", "daemon-reload"]);
    execFileSync("systemctl", ["--user", "enable", "--now", "inkflow"]);
  } catch (error) {
    console.error("systemctl failed (the unit is written to " + target + ")");
    console.error(error && error.message ? error.message : String(error));
  }
  console.log(`Installed systemd user unit: ${target}`);
}

function installWindows() {
  const home = os.homedir();
  const dir = path.join(home, "AppData", "Roaming", "inkflow");
  fs.mkdirSync(dir, { recursive: true });
  const cmdPath = path.join(dir, "inkflow-daemon.cmd");
  const vbsPath = path.join(dir, "inkflow-daemon.vbs");
  const run = quotedCommand().map((arg) => `"${arg}"`).join(" ");
  const lines = ["@echo off", "setlocal", run, "endlocal"];
  fs.writeFileSync(cmdPath, lines.join("\r\n"));
  const vbs = [
    'Set WshShell = CreateObject("WScript.Shell")',
    `WshShell.Run Chr(34) & "${cmdPath}" & Chr(34), 0, False`,
  ];
  fs.writeFileSync(vbsPath, vbs.join("\r\n"));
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
  const startupPath = path.join(startupDir, "inkflow-daemon.vbs");
  fs.mkdirSync(startupDir, { recursive: true });
  fs.copyFileSync(vbsPath, startupPath);
  try {
    execFileSync("wscript.exe", [vbsPath], { stdio: "ignore", detached: true });
  } catch (error) {
    console.error("Could not start the daemon now. It will start at the next login.");
    console.error(error && error.message ? error.message : String(error));
  }
  console.log(`Installed Windows daemon script: ${cmdPath}`);
  console.log(`Installed Windows startup entry: ${startupPath}`);
}

if (process.platform === "darwin") {
  installMac();
} else if (process.platform === "linux") {
  installLinux();
} else if (process.platform === "win32") {
  installWindows();
} else {
  console.error("Unsupported platform: " + process.platform);
  process.exit(1);
}

installHosts();
