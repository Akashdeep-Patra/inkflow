/**
 * Allowed local domains. A browser can open the app through any of these
 * domains or their subdomains when DNS points them to loopback and the domain
 * gateway listens on port 80 or 443. Loopback host names are always allowed.
 */
export const DEFAULT_DOMAINS = ["inkflow.com", "inkflow.app", "inflow.com", "inflow.app"] as const;

/** Normalize one domain entry. Accepts URLs, wildcard prefixes, ports, and case. */
export function normalizeDomain(raw: string): string | null {
  let value = raw.trim().toLowerCase();
  if (!value) return null;
  if (value.includes("://")) {
    try {
      value = new URL(value).hostname;
    } catch {
      return null;
    }
  } else {
    value = value.replace(/^\*\./, "").replace(/^\./, "");
    const slash = value.indexOf("/");
    if (slash !== -1) value = value.slice(0, slash);
    const colon = value.indexOf(":");
    if (colon !== -1) value = value.slice(0, colon);
  }
  value = value.replace(/\.+$/, "");
  if (!value || value.length > 253) return null;
  const labels = value.split(".");
  if (labels.length < 2) return null;
  if (!labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return value;
}

/** Parse a comma or space separated domain list. Falls back to the defaults. */
export function parseDomains(input?: string | readonly string[] | null): string[] {
  const raw = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(/[\s,]+/)
      : [];
  const parsed = raw.map((entry) => normalizeDomain(String(entry))).filter((entry): entry is string => !!entry);
  const unique = [...new Set(parsed)];
  return unique.length ? unique : [...DEFAULT_DOMAINS];
}

/** Read the host name from a Host header. Strips a port and IPv6 brackets. */
export function hostnameFromHost(hostHeader?: string | null): string | null {
  if (!hostHeader) return null;
  let value = hostHeader.trim().toLowerCase();
  if (!value) return null;
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end === -1) return null;
    return value.slice(1, end) || null;
  }
  const colon = value.indexOf(":");
  if (colon !== -1) value = value.slice(0, colon);
  value = value.replace(/\.+$/, "");
  return value || null;
}

export function isLoopbackHostname(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  return (
    name === "localhost" ||
    name.endsWith(".localhost") ||
    name === "::1" ||
    name === "0:0:0:0:0:0:0:1" ||
    /^127\.(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){2}$/.test(name)
  );
}

/** True for a domain and every subdomain below it. */
export function matchesDomain(hostname: string, domains: readonly string[]): boolean {
  const name = hostname.trim().toLowerCase().replace(/\.+$/, "");
  if (!name) return false;
  return domains.some((domain) => name === domain || name.endsWith(`.${domain}`));
}

export function isAllowedHostname(hostname: string, domains: readonly string[]): boolean {
  const name = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  return isLoopbackHostname(name) || matchesDomain(name, domains);
}

/** Check a Host header against loopback, the domain list, and an optional exact host. */
export function isHostHeaderAllowed(
  hostHeader: string | undefined,
  domains: readonly string[],
  exactHost?: string,
  extraHostnames: readonly string[] = [],
): boolean {
  if (!hostHeader) return true;
  if (exactHost && hostHeader.toLowerCase() === exactHost.toLowerCase()) return true;
  const hostname = hostnameFromHost(hostHeader);
  if (!hostname) return false;
  if (extraHostnames.some((name) => hostnameFromHost(name) === hostname)) return true;
  return isAllowedHostname(hostname, domains);
}

/** Check an Origin header against the request Host, loopback, and the domain list. */
export function isOriginAllowed(
  origin: string | undefined | null,
  requestHost: string | undefined | null,
  domains: readonly string[],
): boolean {
  if (!origin) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const originHostname = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (isLoopbackHostname(originHostname) || matchesDomain(originHostname, domains)) return true;
  const requestHostname = hostnameFromHost(requestHost);
  return !!requestHostname && originHostname === requestHostname;
}
