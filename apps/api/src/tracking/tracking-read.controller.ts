import { BadRequestException, Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { TrackingReadService } from "./tracking-read.service";
import { TrackingViewGuard } from "./tracking-view.guard";

const INVALID = { statusCode: 400, message: "Invalid request" };
const uuid = z.string().uuid();

const listSchema = z.object({
  q: z.string().max(200).optional(),
  page: z.number().int().min(1),
  limit: z.number().int().min(1).max(100),
});

@ApiTags("tracking")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, TrackingViewGuard)
@Controller({ version: "1" })
export class TrackingReadController {
  constructor(private readonly tracking: TrackingReadService) {}

  @Get("tracking")
  @ApiOperation({ operationId: "listTrackingOverview" })
  list(@Query() query: Record<string, string | string[] | undefined>) {
    const parsed = listSchema.safeParse({
      q: blank(query.q) ? undefined : text(query.q),
      page: blank(query.page) ? 1 : Number(text(query.page)),
      limit: blank(query.limit) ? 20 : Number(text(query.limit)),
    });
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.tracking.list(parsed.data);
  }

  @Get("freight-bookings/:id/tracking")
  @ApiOperation({ operationId: "getFreightBookingTracking" })
  booking(@Param("id") id: string) {
    const parsed = uuid.safeParse(id);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.tracking.booking(parsed.data);
  }

  @Get("containers/:id/timeline")
  @ApiOperation({ operationId: "getContainerTimeline" })
  timeline(@Param("id") id: string) {
    const parsed = uuid.safeParse(id);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.tracking.timeline(parsed.data);
  }
}

function blank(value: string | string[] | undefined): boolean {
  return value === undefined || value === "";
}

function text(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}
