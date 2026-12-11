import { BadRequestException, Body, Controller, Headers, Param, Patch, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { TrackingCorrectionService } from "./tracking-correction.service";
import { correctionSchema } from "./tracking-correction.rules";
import { TrackingCurrentUpdateGuard } from "./tracking-current-update.guard";

const INVALID = { statusCode: 400, message: "Invalid request" };

@ApiTags("tracking")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, TrackingCurrentUpdateGuard)
@Controller({ version: "1" })
export class TrackingCorrectionController {
  constructor(private readonly corrections: TrackingCorrectionService) {}

  @Patch("containers/:id/tracking")
  @ApiOperation({ operationId: "correctContainerTracking" })
  correct(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const containerId = z.string().uuid().safeParse(id);
    const parsed = correctionSchema.safeParse(body);
    if (!containerId.success || !parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.corrections.correct(
      request.auth.user.id,
      containerId.data,
      requireIdempotencyKey(idempotencyKey),
      parsed.data,
    );
  }
}

function requireIdempotencyKey(value: string | undefined): string {
  const key = value?.trim() ?? "";
  if (key.length < 1 || key.length > 255) {
    throw new BadRequestException(INVALID);
  }
  return key;
}
