const IPV4_REGEX = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6_CHARS_REGEX = /^[0-9a-fA-F:]+$/;

/**
 * Validates and normalizes an IPv4 or IPv6 public IP extracted from HTTP headers
 * (cf-connecting-ip / x-forwarded-for) or socket address. Returns null for empty or invalid values.
 */
export function normalizePublicIp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > 45) return null;

  if (IPV4_REGEX.test(s)) {
    return s;
  }

  // Basic IPv6 validation (contains colons, hex chars only, at most one '::', 2..8 groups)
  if (s.includes(':') && IPV6_CHARS_REGEX.test(s)) {
    const doubleColonMatches = s.match(/::/g);
    if (doubleColonMatches && doubleColonMatches.length > 1) return null;
    if (s.includes(':::')) return null;
    const parts = s.split(':').filter((p) => p.length > 0);
    if (doubleColonMatches) {
      if (parts.length > 7) return null;
    } else if (parts.length !== 8) {
      return null;
    }
    if (parts.some((p) => p.length > 4)) return null;
    return s.toLowerCase();
  }

  return null;
}

/**
 * Validates an RFC1918 private LAN IPv4 address (10.x, 172.16-31.x, 192.168.x) or loopback (127.x).
 * Also strips IPv4-mapped IPv6 prefix (::ffff:192.168.x.x).
 */
export function normalizeLocalIp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  if (s.toLowerCase().startsWith('::ffff:')) {
    s = s.slice(7);
  }
  if (!IPV4_REGEX.test(s)) return null;
  const parts = s.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;

  const is10 = parts[0] === 10;
  const is172 = parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
  const is192 = parts[0] === 192 && parts[1] === 168;
  const isLoopback = parts[0] === 127;
  return is10 || is172 || is192 || isLoopback ? s : null;
}

/**
 * Checks whether two valid IPv4 addresses belong to the same /24 subnet.
 */
export function isSameSubnet24(ipA: string | null | undefined, ipB: string | null | undefined): boolean {
  const a = normalizeLocalIp(ipA);
  const b = normalizeLocalIp(ipB);
  if (!a || !b) return false;
  const pa = a.split('.');
  const pb = b.split('.');
  return pa[0] === pb[0] && pa[1] === pb[1] && pa[2] === pb[2];
}

/**
 * Validates a local relay HTTP(S) base URL (strips trailing slashes).
 */
export function normalizeRelayUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed.length > 240) return '';
  if (!/^https?:\/\/[a-zA-Z0-9.-]+(?::\d{1,5})?(?:\/[^\s]*)?$/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export interface SyncRouteResolution {
  mode: 'LAN' | 'WAN';
  preferred_url: string;
  fallback_url: string;
  same_public_ip: boolean;
  same_subnet: boolean;
}

/**
 * Resolves the optimal sync route between a Client MT5 account and its Master account.
 * Uses LAN only when both share the same public IP (same NAT/router) and same /24 private subnet
 * AND a local relay URL is available; otherwise uses the public WAN server URL (Cloudflare Workers).
 */
export function resolveSyncRoute(params: {
  clientPublicIp?: string | null;
  masterPublicIp?: string | null;
  clientLocalIp?: string | null;
  masterLocalIp?: string | null;
  masterLocalRelayUrl?: string | null;
  publicServerUrl: string;
}): SyncRouteResolution {
  const publicUrl = normalizeRelayUrl(params.publicServerUrl) || '';
  const cPub = normalizePublicIp(params.clientPublicIp);
  const mPub = normalizePublicIp(params.masterPublicIp);
  const cLoc = normalizeLocalIp(params.clientLocalIp);
  const mLoc = normalizeLocalIp(params.masterLocalIp);

  const samePublicIp = Boolean(cPub && mPub && cPub === mPub);
  const sameSubnet = Boolean(cLoc && mLoc && isSameSubnet24(cLoc, mLoc));

  const explicitRelay = normalizeRelayUrl(params.masterLocalRelayUrl);

  if (samePublicIp && sameSubnet && explicitRelay) {
    return {
      mode: 'LAN',
      preferred_url: explicitRelay,
      fallback_url: publicUrl || explicitRelay,
      same_public_ip: true,
      same_subnet: true,
    };
  }

  return {
    mode: 'WAN',
    preferred_url: publicUrl,
    fallback_url: publicUrl,
    same_public_ip: samePublicIp,
    same_subnet: sameSubnet,
  };
}
