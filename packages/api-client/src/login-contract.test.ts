import { describe, expect, it } from "vitest";
import spec from "../openapi.json";
import type { LoginErrors, LoginResponses } from "./generated/types.gen";

describe("login contract", () => {
  it("matches the implemented login responses", () => {
    const responses = spec.paths["/api/v1/auth/login"].post.responses;
    const schemas = spec.components.schemas;

    expect(responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/AuthSessionDto");
    expect(schemas.InvalidRequestDto.properties).toMatchObject({
      statusCode: { enum: [400] },
      message: { enum: ["Invalid request"] },
    });
    expect(responses["400"].description).toContain("forwarding chain");
    expect(schemas.AuthFailureDto.properties.message.enum).toEqual(["Invalid email or password"]);
    expect(responses["401"].description).toContain("inactive user");
    expect(schemas.TooManyRequestsDto.properties).toMatchObject({
      statusCode: { enum: [429] },
      message: { enum: ["Too many requests"] },
    });
    expect(responses["429"].headers["Retry-After"].schema).toEqual({ type: "integer", minimum: 0 });
    expect(responses["429"].description).toContain("ceiling");
    expect(responses["429"].headers["Retry-After"].description).toContain("oldest active IP events");
    expect(responses["429"].headers["Retry-After"].description).toContain("Not a fixed 15-minute lock");
    expect(schemas.ServiceUnavailableDto.properties).toMatchObject({
      statusCode: { enum: [503] },
      message: { enum: ["Service unavailable"] },
    });
    expect(responses["503"].description).toContain("READY");
    expect(JSON.stringify(schemas.ServiceUnavailableDto)).not.toMatch(/host|password|credential/i);

    const errors: LoginErrors = {
      400: { statusCode: 400, message: "Invalid request" },
      401: { statusCode: 401, message: "Invalid email or password" },
      429: { statusCode: 429, message: "Too many requests" },
      503: { statusCode: 503, message: "Service unavailable" },
    };
    const success: LoginResponses[200] = {
      accessToken: "access",
      refreshToken: "refresh",
      expiresIn: 900,
      user: { id: "user", email: "user@act.local", role: "CS", status: "active" },
    };
    expect(errors[429].statusCode).toBe(429);
    expect(success.expiresIn).toBe(900);
  });
});
