import { describe, it, expect } from "vitest";
import { getVersion } from "../../src/server/version";

describe("getVersion", () => {
  it("returns the package version", () => {
    expect(getVersion()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
