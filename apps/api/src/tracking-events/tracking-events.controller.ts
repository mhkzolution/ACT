import { BadRequestException, Body, Controller, Headers, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { TrackingEventCreateGuard } from "./tracking-event-create.guard";
import { createTrackingEventSchema } from "./tracking-event.rules";
import { TrackingEventsService } from "./tracking-events.service";

const INVALID = { statusCode: 400, message: "Invalid request" };

@ApiTags("tracking-events")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, TrackingEventCreateGuard)
@Controller({ version: "1" })
export class TrackingEventsController {
  constructor(private readonly events: TrackingEventsService) {}

  @Post("tracking-events")
  @HttpCode(201)
  @ApiOperation({ operationId: "createManualTrackingEvent" })
  create(
    @Req() request: AuthenticatedRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = createTrackingEventSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.events.create(request.auth.user.id, requireIdempotencyKey(idempotencyKey), parsed.data);
  }
}

function requireIdempotencyKey(value: string | undefined): string {
  const key = value?.trim() ?? "";
  if (key.length < 1 || key.length > 255) {
    throw new BadRequestException(INVALID);
  }
  return key;
}
