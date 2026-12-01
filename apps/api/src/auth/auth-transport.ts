import type { RequestHandler } from "express";
import type { AppRuntime } from "../config/env.schema";

export const AUTH_TRANSPORT_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/refresh",
  "/api/v1/auth/logout",
]);

type ProxyApp = {
  set(name: "trust proxy", value: false | number): void;
};

export function applyTrustedProxy(app: ProxyApp, hops: number | undefined): void {
  app.set("trust proxy", hops ?? false);
}

export function createSecureTransportMiddleware(runtime: AppRuntime): RequestHandler {
  return (request, response, next) => {
    const path = request.originalUrl.split("?")[0] ?? request.originalUrl;
    if (!AUTH_TRANSPORT_PATHS.has(path) || runtime !== "production" || request.secure) {
      next();
      return;
    }
    response.status(403).json({ statusCode: 403, message: "HTTPS required" });
  };
}
