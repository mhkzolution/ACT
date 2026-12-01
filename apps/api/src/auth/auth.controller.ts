import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "./access-token.guard";
import {
  AuthSessionDto,
  CurrentSessionDto,
  LoginRequestDto,
  RefreshRequestDto,
} from "./auth.dto";
import { AuthService } from "./auth.service";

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
  constructor(private readonly auth: AuthService) {}

  @Post("login")
  @HttpCode(200)
  @ApiOperation({ operationId: "login" })
  @ApiOkResponse({ type: AuthSessionDto })
  login(@Body() body: LoginRequestDto): Promise<AuthSessionDto> {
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
