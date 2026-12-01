import { jwtVerify, SignJWT } from "jose";

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

export async function signAccessToken(userId: string, secret: string): Promise<string> {
  return new SignJWT({ tokenType: "access" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(secretKey(secret));
}

export async function verifyAccessToken(token: string, secret: string): Promise<string> {
  const { payload } = await jwtVerify(token, secretKey(secret), {
    algorithms: ["HS256"],
  });
  if (payload.tokenType !== "access" || typeof payload.sub !== "string" || payload.sub.length === 0) {
    throw new Error("invalid access token");
  }
  return payload.sub;
}

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}
