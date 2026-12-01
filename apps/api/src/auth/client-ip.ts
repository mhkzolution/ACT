import { BlockList, isIP } from "node:net";

const INVALID_REQUEST = { statusCode: 400 as const, message: "Invalid request" as const };

export type ClientIpRequest = {
  socket: { remoteAddress?: string | undefined };
  headers: Record<string, string | string[] | undefined>;
};

export type ClientIpResolution = { address: string } | typeof INVALID_REQUEST;

type CanonicalIp = {
  address: string;
  family: "ipv4" | "ipv6";
};

export function resolveClientIp(
  request: ClientIpRequest,
  trustedProxyCidrs: readonly string[],
): ClientIpResolution {
  const peer = canonicalize(request.socket.remoteAddress);
  if (!peer) {
    return INVALID_REQUEST;
  }
  if (trustedProxyCidrs.length === 0 || !matches(peer, trustedProxyCidrs)) {
    return { address: peer.address };
  }
  const forwarded = forwardedChain(request.headers["x-forwarded-for"]);
  for (let index = forwarded.length - 1; index >= 0; index -= 1) {
    const entry = canonicalize(forwarded[index]);
    if (!entry) {
      return INVALID_REQUEST;
    }
    if (!matches(entry, trustedProxyCidrs)) {
      return { address: entry.address };
    }
  }
  return INVALID_REQUEST;
}

function forwardedChain(header: string | string[] | undefined): string[] {
  if (header === undefined) {
    return [];
  }
  const values = Array.isArray(header) ? header : [header];
  const addresses: string[] = [];
  for (const value of values) {
    for (const part of value.split(",")) {
      const token = part.trim();
      if (token !== "") {
        addresses.push(token);
      }
    }
  }
  return addresses;
}

function canonicalize(value: string | undefined): CanonicalIp | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  const unbracketed =
    trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;
  const mapped = unbracketed.toLowerCase().startsWith("::ffff:")
    ? unbracketed.slice("::ffff:".length)
    : undefined;
  if (mapped !== undefined && isIP(mapped) === 4) {
    return { address: mapped, family: "ipv4" };
  }
  if (isIP(unbracketed) === 4) {
    return { address: unbracketed, family: "ipv4" };
  }
  if (isIP(unbracketed) === 6) {
    return { address: unbracketed, family: "ipv6" };
  }
  return undefined;
}

function matches(address: CanonicalIp, cidrs: readonly string[]): boolean {
  const list = new BlockList();
  for (const cidr of cidrs) {
    const slash = cidr.lastIndexOf("/");
    if (slash <= 0) {
      continue;
    }
    const base = cidr.slice(0, slash);
    const prefix = Number(cidr.slice(slash + 1));
    const family = isIP(base);
    if ((family !== 4 && family !== 6) || !Number.isInteger(prefix)) {
      continue;
    }
    list.addSubnet(base, prefix, family === 4 ? "ipv4" : "ipv6");
  }
  return list.check(address.address, address.family);
}
