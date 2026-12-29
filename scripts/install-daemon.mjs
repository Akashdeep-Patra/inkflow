import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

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

// Prefer the installed binary. Fall back to the running Bun plus the source CLI.
const inkflowPath = findOnPath("inkflow");
const command = inkflowPath ? [inkflowPath] : [findOnPath("bun") ?? process.execPath, cliPath];

function installMac() {
  const home = os.homedir();
  const label = "com.inkflow";
  const args = [...command, "--daemon"].map((arg) => `\t\t<string>${arg}</string>`).join("\n");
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
ExecStart=${[...command, "--daemon"].join(" ")}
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
  const run = [...command, "--daemon"].map((arg) => `"${arg}"`).join(" ");
  const lines = ["@echo off", "setlocal", run, "endlocal"];
  fs.writeFileSync(cmdPath, lines.join("\r\n"));
  console.log(`Installed Windows daemon script: ${cmdPath}`);
  console.log("Run that script to start the daemon.");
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
