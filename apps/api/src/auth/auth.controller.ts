import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import type { Request, Response } from "express";
import { z } from "zod";
import { parseEnv } from "../config/env.schema";
import { AccessTokenGuard, type AuthenticatedRequest } from "./access-token.guard";
import { retryAfterSeconds } from "./abuse-delay";
import { AbuseRedisService } from "./abuse-redis.service";
import {
  AuthFailureDto,
  AuthSessionDto,
  CurrentSessionDto,
  InvalidRequestDto,
  LoginRequestDto,
  RefreshRequestDto,
  ServiceUnavailableDto,
  TooManyRequestsDto,
} from "./auth.dto";
import { AuthService, serviceUnavailable } from "./auth.service";
import { resolveClientIp } from "./client-ip";

const loginSchema = z.object({
  email: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(1024),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1).max(512),
});

@ApiTags("auth")
@Controller({ path: "auth", version: "1" })
export class AuthController {
  private readonly trustedProxyCidrs: readonly string[];

  constructor(
    private readonly auth: AuthService,
    private readonly abuseRedis: AbuseRedisService,
  ) {
    this.trustedProxyCidrs = parseEnv(process.env).trustedProxyCidrs;
  }

  @Post("login")
  @HttpCode(200)
  @ApiOperation({ operationId: "login" })
  @ApiOkResponse({ type: AuthSessionDto })
  @ApiBadRequestResponse({
    type: InvalidRequestDto,
    description:
      "The request body is invalid, or a trusted proxy supplied a missing, empty, malformed, or all-trusted forwarding chain. The forwarding-chain failure is returned before credential verification.",
  })
  @ApiUnauthorizedResponse({
    type: AuthFailureDto,
    description:
      "Unknown email, incorrect password, and inactive user return this same body. The response does not say which of those cases occurred.",
  })
  @ApiResponse({
    status: 429,
    type: TooManyRequestsDto,
    description:
      "The client IP has exceeded 30 login requests in the rolling 15-minute window. Retry-After is an integer number of seconds, rounded up with ceiling, and recalculated for each rejected request from the oldest active events that must expire before another request fits. This is not a fixed 15-minute lock. The rejected request does not record an email failure.",
    headers: {
      "Retry-After": {
        description:
          "Whole seconds, calculated with ceiling, until enough of the oldest active IP events expire for another login request to fit. Recalculated on every rejected request. Not a fixed 15-minute lock.",
        schema: { type: "integer", minimum: 0 },
      },
    },
  })
  @ApiResponse({
    status: 503,
    type: ServiceUnavailableDto,
    description:
      "Login is unavailable while Abuse Redis is not READY, including STARTING, RECOVERING, and FAILED, or when a required Redis operation fails. The body does not include a host, credential, or internal error.",
  })
  async login(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: LoginRequestDto,
  ): Promise<AuthSessionDto> {
    const resolved = resolveClientIp(
      {
        socket: { remoteAddress: request.socket?.remoteAddress },
        headers: request.headers,
      },
      this.trustedProxyCidrs,
    );
    if ("statusCode" in resolved) {
      throw new BadRequestException(resolved);
    }
    if (this.abuseRedis.state !== "READY") {
      throw serviceUnavailable();
    }
    const ipAdmission = await this.abuseRedis.checkAndRecordIpRequest(resolved.address, Date.now());
    if (ipAdmission.status === "unavailable") {
      throw serviceUnavailable();
    }
    if (ipAdmission.status === "rejected") {
      response.setHeader("Retry-After", String(retryAfterSeconds(ipAdmission.retryAfterSeconds)));
      throw new HttpException(
        { statusCode: 429, message: "Too many requests" },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    return this.auth.login(parsed.data.email, parsed.data.password);
  }

  @Post("refresh")
  @HttpCode(200)
  @ApiOperation({ operationId: "refreshSession" })
  @ApiOkResponse({ type: AuthSessionDto })
  refresh(@Body() body: RefreshRequestDto): Promise<AuthSessionDto> {
    const parsed = refreshSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    return this.auth.refresh(parsed.data.refreshToken);
  }

  @Post("logout")
  @HttpCode(204)
  @ApiOperation({ operationId: "logout" })
  async logout(@Body() body: RefreshRequestDto): Promise<void> {
    const parsed = refreshSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    await this.auth.logout(parsed.data.refreshToken);
  }

  @Get("session")
  @UseGuards(AccessTokenGuard)
  @ApiBearerAuth()
  @ApiOperation({ operationId: "getSession" })
  @ApiOkResponse({ type: CurrentSessionDto })
  session(@Req() request: AuthenticatedRequest): CurrentSessionDto {
    if (!request.auth) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    return request.auth;
  }
}
