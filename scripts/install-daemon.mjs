import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(root, "src", "server", "cli.ts");

function findBun() {
  if (process.versions && process.versions.bun) return process.execPath;
  try {
    const { stdout } = execFileSync("bash", ["-lc", "command -v bun"], { encoding: "utf8" });
    const found = stdout.trim();
    if (found) return found;
  } catch {}
  try {
    const { stdout } = execFileSync("cmd", ["/c", "where", "bun"], { encoding: "utf8" });
    const found = stdout.trim().split("\n")[0];
    if (found) return found;
  } catch {}
  return "bun";
}

const bunPath = findBun();

function installMac() {
  const home = os.homedir();
  const label = "com.inkflow";
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${label}</string>
	<key>ProgramArguments</key>
	<array>
		<string>${bunPath}</string>
		<string>${cliPath}</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<false/>
	<key>StandardOutPath</key>
	<string>/tmp/inkflow-daemon.log</string>
	<key>StandardErrorPath</key>
	<string>/tmp/inkflow-daemon.err</string>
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
ExecStart=${bunPath} ${cliPath}
Restart=on-failure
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
  const lines = [
    "@echo off",
    `setlocal`,
    `set BUN=${bunPath}`,
    `set CLI=${cliPath}`,
    `"%BUN%" "%CLI%"`,
    `endlocal`,
  ];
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
