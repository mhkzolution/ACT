import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { configureApp } from "../configure-app";
import { applyTrustedProxy, createSecureTransportMiddleware } from "./auth-transport";

describe("auth transport", () => {
  it("allows local http and ignores a client-supplied forwarded protocol", async () => {
    const local = express();
    applyTrustedProxy(local, undefined);
    local.use(createSecureTransportMiddleware("development"));
    local.post("/api/v1/auth/login", (_req, res) => {
      res.status(204).end();
    });
    const allowed = await request(local).post("/api/v1/auth/login");
    expect(allowed.status).toBe(204);

    const production = express();
    applyTrustedProxy(production, undefined);
    production.use(createSecureTransportMiddleware("production"));
    production.post("/api/v1/auth/refresh", (_req, res) => {
      res.status(204).end();
    });
    const spoofed = await request(production)
      .post("/api/v1/auth/refresh")
      .set("X-Forwarded-Proto", "https");
    expect(spoofed.status).toBe(403);
    expect(spoofed.body).toEqual({ statusCode: 403, message: "HTTPS required" });
  });

  it("honors forwarded https only for an explicit proxy hop count", async () => {
    const app = express();
    applyTrustedProxy(app, 1);
    app.use(createSecureTransportMiddleware("production"));
    for (const path of ["/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/logout"]) {
      app.post(path, (_req, res) => {
        res.status(204).end();
      });
    }
    app.get("/api/v1/health", (_req, res) => {
      res.status(200).json({ status: "ok" });
    });

    const login = await request(app).post("/api/v1/auth/login").set("X-Forwarded-Proto", "https");
    const refresh = await request(app)
      .post("/api/v1/auth/refresh")
      .set("X-Forwarded-Proto", "https");
    const logout = await request(app).post("/api/v1/auth/logout").set("X-Forwarded-Proto", "http");
    const health = await request(app).get("/api/v1/health");
    expect(login.status).toBe(204);
    expect(refresh.status).toBe(204);
    expect(logout.status).toBe(403);
    expect(health.status).toBe(200);
  });

  it("installs an untrusted proxy and the auth transport check", () => {
    const set = vi.fn();
    const use = vi.fn();
    const app = {
      setGlobalPrefix: vi.fn(),
      enableVersioning: vi.fn(),
      enableCors: vi.fn(),
      useGlobalFilters: vi.fn(),
      get: () => {
        throw new Error("no logger");
      },
      getHttpAdapter: () => ({ getInstance: () => ({ set, use }) }),
    };
    configureApp(app as never);
    expect(set).toHaveBeenCalledWith("trust proxy", false);
    expect(use).toHaveBeenCalledOnce();
  });
});
