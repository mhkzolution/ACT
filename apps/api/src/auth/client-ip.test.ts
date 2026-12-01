import { describe, expect, it } from "vitest";
import { parseEnv, TEST_ABUSE_HMAC_SECRET, TEST_JWT_SECRET } from "../config/env.schema";
import { resolveClientIp } from "./client-ip";

const invalidRequest = { statusCode: 400, message: "Invalid request" };

describe("resolveClientIp", () => {
  it("uses the socket peer when no trusted cidrs are configured", () => {
    expect(
      resolveClientIp(
        request("203.0.113.8", {
          "x-forwarded-for": "198.51.100.10",
          "x-real-ip": "198.51.100.11",
        }),
        [],
      ),
    ).toEqual({ address: "203.0.113.8" });
  });

  it("uses the socket peer when an untrusted peer sends X-Forwarded-For", () => {
    expect(
      resolveClientIp(
        request("203.0.113.8", { "x-forwarded-for": "198.51.100.10" }),
        ["10.0.0.0/8"],
      ),
    ).toEqual({ address: "203.0.113.8" });
  });

  it("uses the socket peer when an untrusted peer sends X-Real-IP", () => {
    expect(
      resolveClientIp(request("203.0.113.8", { "x-real-ip": "198.51.100.11" }), ["10.0.0.0/8"]),
    ).toEqual({ address: "203.0.113.8" });
  });

  it("selects the forwarded client when the immediate peer is trusted", () => {
    expect(
      resolveClientIp(request("10.0.0.5", { "x-forwarded-for": "203.0.113.9" }), ["10.0.0.0/8"]),
    ).toEqual({ address: "203.0.113.9" });
  });

  it("skips multiple trusted hops and keeps the rightmost untrusted address", () => {
    expect(
      resolveClientIp(
        request("10.0.0.2", {
          "x-forwarded-for": "198.51.100.4, 203.0.113.9, 10.1.0.8, 10.2.0.8",
        }),
        ["10.0.0.0/8"],
      ),
    ).toEqual({ address: "203.0.113.9" });
  });

  it("walks an array of forwarding headers from right to left", () => {
    expect(
      resolveClientIp(
        request("10.0.0.2", {
          "x-forwarded-for": ["198.51.100.4, 203.0.113.9", "10.1.0.8"],
        }),
        ["10.0.0.0/8"],
      ),
    ).toEqual({ address: "203.0.113.9" });
  });

  it("matches an IPv4 peer inside the configured CIDR", () => {
    expect(
      resolveClientIp(request("10.255.0.1", { "x-forwarded-for": "203.0.113.7" }), ["10.0.0.0/8"]),
    ).toEqual({ address: "203.0.113.7" });
    expect(
      resolveClientIp(request("11.0.0.1", { "x-forwarded-for": "203.0.113.7" }), ["10.0.0.0/8"]),
    ).toEqual({ address: "11.0.0.1" });
  });

  it("matches an IPv6 peer and forwarded address inside the configured CIDR", () => {
    expect(
      resolveClientIp(
        request("2001:db8:1::8", { "x-forwarded-for": "2001:db8:2::5, 2001:db8:1::9" }),
        ["2001:db8:1::/48"],
      ),
    ).toEqual({ address: "2001:db8:2::5" });
    expect(
      resolveClientIp(
        request("2001:db8:9::1", { "x-forwarded-for": "2001:db8:2::5" }),
        ["2001:db8:1::/48"],
      ),
    ).toEqual({ address: "2001:db8:9::1" });
  });

  it("accepts a bracketed IPv6 client and an IPv4-mapped trusted peer", () => {
    expect(
      resolveClientIp(
        request("::ffff:10.0.0.5", { "x-forwarded-for": "[2001:db8::5]" }),
        ["10.0.0.0/8"],
      ),
    ).toEqual({ address: "2001:db8::5" });
  });

  it("returns 400 when every forwarded address is trusted", () => {
    expect(
      resolveClientIp(
        request("10.0.0.2", { "x-forwarded-for": "10.1.1.1, 10.2.2.2" }),
        ["10.0.0.0/8"],
      ),
    ).toEqual(invalidRequest);
  });

  it("returns 400 for a missing, empty, or malformed forwarding header from a trusted peer", () => {
    expect(resolveClientIp(request("10.0.0.2"), ["10.0.0.0/8"])).toEqual(invalidRequest);
    expect(
      resolveClientIp(request("10.0.0.2", { "x-forwarded-for": "   " }), ["10.0.0.0/8"]),
    ).toEqual(invalidRequest);
    expect(
      resolveClientIp(request("10.0.0.2", { "x-forwarded-for": "203.0.113.9, unknown" }), [
        "10.0.0.0/8",
      ]),
    ).toEqual(invalidRequest);
    expect(resolveClientIp(request(undefined), [])).toEqual(invalidRequest);
  });

  it("does not use X-Real-IP when a trusted peer sends no forwarding chain", () => {
    expect(
      resolveClientIp(request("10.0.0.2", { "x-real-ip": "203.0.113.9" }), ["10.0.0.0/8"]),
    ).toEqual(invalidRequest);
  });

  it("uses the CIDR list produced by the environment parser", () => {
    const cidrs = parseEnv({
      DATABASE_URL: "postgresql://act:act@localhost:5432/act?schema=public",
      WEB_ORIGIN: "http://localhost:3000",
      JWT_SECRET: TEST_JWT_SECRET,
      ABUSE_HMAC_ACTIVE_KEY_VERSION: "1",
      ABUSE_HMAC_SECRET_V1: TEST_ABUSE_HMAC_SECRET,
      TRUSTED_PROXY_CIDRS: "192.168.0.0/16, 2001:db8::/32",
    }).trustedProxyCidrs;
    expect(
      resolveClientIp(request("192.168.1.20", { "x-forwarded-for": "203.0.113.4" }), cidrs),
    ).toEqual({ address: "203.0.113.4" });
    expect(
      resolveClientIp(request("2001:db8::20", { "x-forwarded-for": "203.0.113.4" }), cidrs),
    ).toEqual({ address: "203.0.113.4" });
  });
});

function request(
  remoteAddress: string | undefined,
  headers: Record<string, string | string[] | undefined> = {},
) {
  return { socket: { remoteAddress }, headers };
}
