import { describe, expect, it } from "vitest";
import * as os from "node:os";
import * as path from "node:path";
import * as fs from "node:fs";
import { instanceFilePath, readInstanceFile, writeInstanceFile, type InstanceInfo } from "../../src/server/instance";

describe("instance file", () => {
  it("writes and reads an instance file", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "inkflow-instance-"));
    const info: InstanceInfo = { port: 47821, token: "secret", pid: 123, version: "1.0.0" };
    writeInstanceFile(info, home);
    const found = readInstanceFile(home);
    expect(found).toEqual(info);
    expect(fs.statSync(instanceFilePath(home)).mode & 0o077).toBe(0);
  });

  it("returns null for a missing file", () => {
    expect(readInstanceFile(path.join(os.tmpdir(), "inkflow-nope-"))).toBeNull();
  });
});
