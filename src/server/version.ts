import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { embeddedVersion } from "./embedded";

export function getVersion(): string {
  const embedded = embeddedVersion();
  if (embedded) return embedded;
  const packageJsonPath = fileURLToPath(new URL("../../package.json", import.meta.url));
  try {
    const raw = fs.readFileSync(packageJsonPath, "utf8");
    const pkg = JSON.parse(raw) as { version?: string };
    return typeof pkg.version === "string" ? pkg.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}
