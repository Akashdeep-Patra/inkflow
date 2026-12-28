import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";

export type InstanceInfo = {
  port: number;
  token: string;
  pid: number;
  version: string;
};

export function instanceFilePath(homeDir: string = os.homedir()): string {
  return path.join(homeDir, ".inkflow", "instance.json");
}

export function writeInstanceFile(info: InstanceInfo, homeDir?: string): void {
  const dir = path.dirname(instanceFilePath(homeDir));
  fs.mkdirSync(dir, { recursive: true });
  const file = instanceFilePath(homeDir);
  const tmp = path.join(dir, `.instance-${randomBytes(6).toString("hex")}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(info, null, 2));
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

export function readInstanceFile(homeDir?: string): InstanceInfo | null {
  try {
    const raw = fs.readFileSync(instanceFilePath(homeDir), "utf8");
    const value = JSON.parse(raw) as Partial<InstanceInfo>;
    if (!value || typeof value.port !== "number" || typeof value.token !== "string") return null;
    return {
      port: value.port,
      token: value.token,
      pid: value.pid ?? -1,
      version: value.version ?? "1.0.0",
    };
  } catch {
    return null;
  }
}
