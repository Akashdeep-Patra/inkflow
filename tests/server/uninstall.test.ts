import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { uninstallInkflow } from "../../src/server/uninstall";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "inkflow-uninstall-"));
}

describe("uninstall", () => {
  it("removes the launchd service, routing entries, and runtime state on macOS", async () => {
    const home = tempDir();
    const state = path.join(home, ".inkflow");
    fs.mkdirSync(state, { recursive: true });
    fs.writeFileSync(path.join(state, "daemon.json"), JSON.stringify({ pid: 111, port: 47821 }));
    fs.writeFileSync(path.join(state, "instance.json"), JSON.stringify({ pid: 222, port: 47821 }));
    fs.writeFileSync(path.join(state, "known_hosts"), "host key");
    fs.writeFileSync(path.join(state, "local-cert.pem"), "keep me");

    const plist = path.join(home, "Library/LaunchAgents/com.inkflow.plist");
    fs.mkdirSync(path.dirname(plist), { recursive: true });
    fs.writeFileSync(plist, "plist");

    const hosts = path.join(home, "hosts");
    fs.writeFileSync(
      hosts,
      [
        "127.0.0.1 localhost",
        "# inkflow-routing-start",
        "127.0.0.1 inkflow.com # inkflow",
        "# inkflow-routing-end",
        "127.0.0.1 app.inflow.com # inkflow",
        "127.0.0.1 other.test",
      ].join("\n"),
    );
    const resolverDir = path.join(home, "resolver");
    fs.mkdirSync(resolverDir, { recursive: true });
    fs.writeFileSync(path.join(resolverDir, "inkflow.com"), "nameserver 127.0.0.1 # inkflow");
    fs.writeFileSync(path.join(resolverDir, "inflow.app"), "nameserver 127.0.0.1");

    const logDir = path.join(home, "logs");
    fs.mkdirSync(logDir, { recursive: true });
    fs.writeFileSync(path.join(logDir, "inkflow-daemon.log"), "log");
    fs.writeFileSync(path.join(logDir, "inkflow-daemon.err"), "err");

    const calls: string[][] = [];
    const alive = new Set([111, 222]);
    const result = await uninstallInkflow({
      home,
      platform: "darwin",
      hostsPath: hosts,
      resolverDir,
      logDir,
      run: (command, args) => calls.push([command, ...args]),
      isAlive: (pid) => alive.has(pid),
      kill: (pid) => alive.delete(pid),
      sleep: async () => {},
    });

    expect(calls.some((c) => c[0] === "launchctl" && c[1] === "bootout")).toBe(true);
    expect(calls.some((c) => c[0] === "launchctl" && c[1] === "unload")).toBe(true);
    expect(alive.size).toBe(0);
    expect(fs.existsSync(plist)).toBe(false);
    expect(fs.existsSync(path.join(state, "daemon.json"))).toBe(false);
    expect(fs.existsSync(path.join(state, "instance.json"))).toBe(false);
    expect(fs.existsSync(path.join(state, "known_hosts"))).toBe(false);
    // User files in the state folder stay.
    expect(fs.existsSync(path.join(state, "local-cert.pem"))).toBe(true);
    expect(fs.readFileSync(hosts, "utf8")).toBe("127.0.0.1 localhost\n127.0.0.1 other.test\n");
    expect(fs.existsSync(path.join(resolverDir, "inkflow.com"))).toBe(false);
    // Unmarked resolver file is not ours, so it stays.
    expect(fs.existsSync(path.join(resolverDir, "inflow.app"))).toBe(true);
    expect(fs.existsSync(path.join(logDir, "inkflow-daemon.log"))).toBe(false);
    expect(result.warnings).toEqual([]);
  });

  it("removes the systemd user unit on Linux", async () => {
    const home = tempDir();
    const unit = path.join(home, ".config/systemd/user/inkflow.service");
    fs.mkdirSync(path.dirname(unit), { recursive: true });
    fs.writeFileSync(unit, "[Unit]");

    const calls: string[][] = [];
    const result = await uninstallInkflow({
      home,
      platform: "linux",
      hostsPath: path.join(home, "missing-hosts"),
      resolverDir: path.join(home, "missing-resolver"),
      logDir: tempDir(),
      run: (command, args) => calls.push([command, ...args]),
      sleep: async () => {},
    });

    expect(calls).toContainEqual(["systemctl", "--user", "disable", "--now", "inkflow.service"]);
    expect(calls).toContainEqual(["systemctl", "--user", "daemon-reload"]);
    expect(fs.existsSync(unit)).toBe(false);
    expect(result.removed).toContain(unit);
  });

  it("removes the Windows startup files and hosts block", async () => {
    const home = tempDir();
    const dir = path.join(home, "AppData", "Roaming", "inkflow");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "inkflow-daemon.cmd"), "@echo off");
    fs.writeFileSync(path.join(dir, "inkflow-daemon.vbs"), "vbs");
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
    fs.mkdirSync(startupDir, { recursive: true });
    fs.writeFileSync(path.join(startupDir, "inkflow-daemon.vbs"), "vbs");

    const hosts = path.join(home, "hosts");
    fs.writeFileSync(hosts, "127.0.0.1 localhost\n# inkflow-routing-start\n127.0.0.1 inkflow.com # inkflow\n# inkflow-routing-end\n");

    const result = await uninstallInkflow({
      home,
      platform: "win32",
      hostsPath: hosts,
      logDir: tempDir(),
      sleep: async () => {},
    });

    expect(fs.existsSync(dir)).toBe(false);
    expect(fs.existsSync(path.join(startupDir, "inkflow-daemon.vbs"))).toBe(false);
    expect(fs.readFileSync(hosts, "utf8")).toBe("127.0.0.1 localhost\n");
    expect(result.warnings).toEqual([]);
  });
});
