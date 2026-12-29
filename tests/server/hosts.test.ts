import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyHostsRouting, removeHostsRouting, routedHostnames, writeHostsFile } from "../../src/server/hosts";

describe("hosts routing", () => {
  it("lists the base domain, www and app names", () => {
    expect(routedHostnames(["inkflow.com"])).toEqual(["inkflow.com", "www.inkflow.com", "app.inkflow.com"]);
    expect(routedHostnames(["bad domain", "inflow.app"])).toEqual(["inflow.app", "www.inflow.app", "app.inflow.app"]);
  });

  it("adds a marked block and keeps existing hosts lines", () => {
    const raw = "127.0.0.1 localhost\n";
    const next = applyHostsRouting(raw, ["inkflow.com", "inflow.com"]);
    expect(next).toContain("127.0.0.1 localhost");
    expect(next).toContain("127.0.0.1 inkflow.com www.inkflow.com app.inkflow.com # inkflow");
    expect(next).toContain("127.0.0.1 inflow.com www.inflow.com app.inflow.com # inkflow");
    expect(next).toContain("# inkflow-routing-start");
    expect(next).toContain("# inkflow-routing-end");
  });

  it("replaces an old block instead of adding a second one", () => {
    const first = applyHostsRouting("127.0.0.1 localhost\n", ["inkflow.com"]);
    const second = applyHostsRouting(first, ["inflow.app"]);
    expect(second.match(/# inkflow-routing-start/g)?.length).toBe(1);
    expect(second).not.toContain("inkflow.com");
    expect(second).toContain("inflow.app");
  });

  it("removes only Inkflow lines", () => {
    const raw = [
      "127.0.0.1 localhost",
      "# inkflow-routing-start",
      "127.0.0.1 inkflow.com # inkflow",
      "# inkflow-routing-end",
      "127.0.0.1 app.inflow.com # inkflow",
      "127.0.0.1 other.test",
    ].join("\n");
    expect(removeHostsRouting(raw)).toBe("127.0.0.1 localhost\n127.0.0.1 other.test\n");
  });

  it("writes a writable hosts file", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inkflow-hosts-"));
    const file = path.join(dir, "hosts");
    fs.writeFileSync(file, "127.0.0.1 localhost\n");
    const next = applyHostsRouting(fs.readFileSync(file, "utf8"), ["inkflow.com"]);
    const result = writeHostsFile(file, next, "linux");
    expect(result).toEqual({ updated: true, elevated: false });
    expect(fs.readFileSync(file, "utf8")).toContain("inkflow.com");
  });
});
