import { describe, expect, it } from "vitest";
import {
  DEFAULT_DOMAINS,
  hostnameFromHost,
  isAllowedHostname,
  isHostHeaderAllowed,
  isLoopbackHostname,
  isOriginAllowed,
  matchesDomain,
  normalizeDomain,
  parseDomains,
} from "../../src/server/domains";

describe("local domain list", () => {
  it("includes Inkflow and Inflow domains by default", () => {
    expect(DEFAULT_DOMAINS).toContain("inkflow.com");
    expect(DEFAULT_DOMAINS).toContain("inkflow.app");
    expect(DEFAULT_DOMAINS).toContain("inflow.com");
    expect(DEFAULT_DOMAINS).toContain("inflow.app");
    expect(parseDomains(undefined)).toEqual([...DEFAULT_DOMAINS]);
  });

  it("parses wildcard, URL, port, and mixed-case entries and drops duplicates", () => {
    expect(parseDomains("*.Inkflow.com, https://app.inflow.app/path, inkflow.app:443, bad entry, inkflow.com")).toEqual([
      "inkflow.com",
      "app.inflow.app",
      "inkflow.app",
    ]);
  });

  it("matches a domain and its subdomains but not suffix lookalikes", () => {
    expect(matchesDomain("inkflow.com", ["inkflow.com"])).toBe(true);
    expect(matchesDomain("app.inkflow.com", ["inkflow.com"])).toBe(true);
    expect(matchesDomain("a.b.inkflow.com", ["inkflow.com"])).toBe(true);
    expect(matchesDomain("evilinkflow.com", ["inkflow.com"])).toBe(false);
    expect(matchesDomain("inkflow.com.evil.example", ["inkflow.com"])).toBe(false);
    expect(matchesDomain("inkflow.co", ["inkflow.com"])).toBe(false);
  });

  it("normalizes domains and host headers", () => {
    expect(normalizeDomain("*.INKFLOW.com")).toBe("inkflow.com");
    expect(normalizeDomain("http://app.inkflow.app:47821/x")).toBe("app.inkflow.app");
    expect(normalizeDomain("localhost")).toBeNull();
    expect(hostnameFromHost("App.Inkflow.com:47821")).toBe("app.inkflow.com");
    expect(hostnameFromHost("[::1]:47821")).toBe("::1");
    expect(hostnameFromHost("inkflow.com.")).toBe("inkflow.com");
  });

  it("allows loopback and configured domains in Host headers", () => {
    const domains = ["inkflow.com", "inkflow.app"];
    expect(isLoopbackHostname("localhost")).toBe(true);
    expect(isLoopbackHostname("foo.localhost")).toBe(true);
    expect(isLoopbackHostname("127.0.0.1")).toBe(true);
    expect(isLoopbackHostname("::1")).toBe(true);
    expect(isLoopbackHostname("127.0.0.1.evil.example")).toBe(false);
    expect(isAllowedHostname("app.inkflow.app", domains)).toBe(true);
    expect(isHostHeaderAllowed("127.0.0.1:47821", domains)).toBe(true);
    expect(isHostHeaderAllowed("app.inkflow.app:80", domains)).toBe(true);
    expect(isHostHeaderAllowed("evil.example:80", domains)).toBe(false);
    expect(isHostHeaderAllowed("evil.example", domains, "evil.example")).toBe(true);
  });

  it("allows origins from the same host, loopback, and configured domains", () => {
    const domains = ["inkflow.com", "inkflow.app"];
    expect(isOriginAllowed(undefined, "127.0.0.1:47821", domains)).toBe(true);
    expect(isOriginAllowed("https://app.inkflow.app", "127.0.0.1:47821", domains)).toBe(true);
    expect(isOriginAllowed("https://inkflow.com", "inkflow.com", domains)).toBe(true);
    expect(isOriginAllowed("http://127.0.0.1:47821", "inkflow.com", domains)).toBe(true);
    expect(isOriginAllowed("https://evil.example", "127.0.0.1:47821", domains)).toBe(false);
    expect(isOriginAllowed("https://inkflow.com.evil.example", "inkflow.com", domains)).toBe(false);
    expect(isOriginAllowed("not a url", "127.0.0.1:47821", domains)).toBe(false);
  });
});
