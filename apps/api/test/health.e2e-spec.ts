import { inspect } from "node:util";
import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { HealthController } from "../src/health/health.controller";
import { HealthService } from "../src/health/health.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { getLoggerToken } from "nestjs-pino";

describe("GET /api/v1/health", () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("reports database up", async () => {
    const response = await request(app.getHttpServer()).get("/api/v1/health");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: "ok",
      database: "up",
    });
    expect(response.body.timestamp).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
  });
});

describe("GET /api/v1/health when the database query fails", () => {
  it("returns the health object with HTTP 503", async () => {
    const logger = { error: vi.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        {
          provide: PrismaService,
          useValue: {
            $queryRaw: vi
              .fn()
              .mockRejectedValue(
                new Error(
                  "postgresql://act:act@localhost:5432/act?schema=public",
                ),
              ),
          },
        },
        {
          provide: getLoggerToken(HealthService.name),
          useValue: logger,
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    const response = await request(app.getHttpServer()).get("/api/v1/health");

    expect(response.status).toBe(503);
    expect(Object.keys(response.body).sort()).toEqual([
      "database",
      "status",
      "timestamp",
    ]);
    expect(response.body).toMatchObject({
      status: "error",
      database: "down",
    });
    expect(response.body.timestamp).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    expect(logger.error).toHaveBeenCalledWith(
      { err: { name: "Error" } },
      "database health check failed",
    );
    const recorded = inspect(logger.error.mock.calls, {
      depth: 8,
      getters: true,
    });
    expect(recorded).not.toContain("postgresql://");
    expect(recorded).not.toContain("act:act");
    await app.close();
  });
});
