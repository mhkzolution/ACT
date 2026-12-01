import { Controller, Get } from "@nestjs/common";
import { BadRequestException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { AllExceptionsFilter } from "./all-exceptions.filter";

@Controller("boom")
class BoomController {
  @Get("unknown")
  unknown(): void {
    throw new Error("postgresql://act:act@localhost/secret");
  }

  @Get("http")
  http(): void {
    throw new BadRequestException("Missing field");
  }
}

describe("AllExceptionsFilter", () => {
  it("hides unexpected error details", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BoomController],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter({ error: vi.fn() } as never));
    await app.init();

    const response = await request(app.getHttpServer()).get("/boom/unknown");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      statusCode: 500,
      message: "Internal server error",
    });
    await app.close();
  });

  it("keeps an HttpException body", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BoomController],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter({ error: vi.fn() } as never));
    await app.init();

    const response = await request(app.getHttpServer()).get("/boom/http");

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      statusCode: 400,
      message: "Missing field",
    });
    await app.close();
  });
});
