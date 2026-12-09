import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { ActualBookingService } from "./actual-booking.command";
import { BookingUpdateGuard, MonthlyPoolUpdateGuard, MonthlyPoolViewGuard } from "./monthly-pool.guards";

const INVALID = { statusCode: 400, message: "Invalid request" };
const createSchema = z.object({
  containerType: z.enum(["20GP", "40DC", "40HC"]),
  quantity: z.number().int().min(1),
}).strict();
const updateSchema = createSchema;
const linkSchema = z.object({ actualBookingId: z.string().uuid() }).strict();
const cancelSchema = z.object({ reason: z.string().trim().min(1) }).strict();
const reduceSchema = z.object({
  newQuantity: z.number().int().min(0),
  reason: z.string().trim().min(1),
  version: z.number().int().min(1),
  confirmZero: z.boolean(),
}).strict().refine((body) => body.confirmZero === (body.newQuantity === 0));

@ApiTags("actual-bookings")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller()
export class ActualBookingsController {
  constructor(private readonly bookings: ActualBookingService) {}

  @Post("actual-bookings")
  @HttpCode(200)
  @UseGuards(BookingUpdateGuard)
  @ApiOperation({ operationId: "createActualBooking" })
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.create(request.auth.user.id, parsed.data);
  }

  @Get("actual-bookings/:id/eligible-allocations")
  @UseGuards(MonthlyPoolViewGuard)
  @ApiOperation({ operationId: "listEligibleAllocations" })
  eligible(@Param("id") id: string) {
    const bookingId = z.string().uuid().safeParse(id);
    if (!bookingId.success) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.eligibleAllocations(bookingId.data);
  }

  @Get("actual-bookings/:id")
  @UseGuards(MonthlyPoolViewGuard)
  @ApiOperation({ operationId: "getActualBooking" })
  get(@Param("id") id: string) {
    const bookingId = z.string().uuid().safeParse(id);
    if (!bookingId.success) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.get(bookingId.data);
  }

  @Patch("actual-bookings/:id")
  @HttpCode(200)
  @UseGuards(BookingUpdateGuard)
  @ApiOperation({ operationId: "updateActualBooking" })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
  ) {
    const bookingId = z.string().uuid().safeParse(id);
    const parsed = updateSchema.safeParse(body);
    if (!bookingId.success || !parsed.success || !request.auth || !key?.trim() || key.length > 255) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.update(bookingId.data, request.auth.user.id, key.trim(), parsed.data);
  }

  @Post("allocations/:id/link")
  @HttpCode(200)
  @UseGuards(MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "linkActualBooking" })
  link(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
  ) {
    const allocationId = z.string().uuid().safeParse(id);
    const parsed = linkSchema.safeParse(body);
    if (!allocationId.success || !parsed.success || !request.auth || !key?.trim() || key.length > 255) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.link(allocationId.data, request.auth.user.id, key.trim(), parsed.data.actualBookingId);
  }

  @Post("actual-bookings/:id/cancel")
  @HttpCode(200)
  @UseGuards(BookingUpdateGuard, MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "cancelActualBooking" })
  cancel(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
  ) {
    const bookingId = z.string().uuid().safeParse(id);
    const parsed = cancelSchema.safeParse(body);
    if (!bookingId.success || !parsed.success || !request.auth || !key?.trim() || key.length > 255) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.cancel(bookingId.data, request.auth.user.id, key.trim(), parsed.data.reason);
  }

  @Post("actual-bookings/:id/reduce")
  @HttpCode(200)
  @UseGuards(BookingUpdateGuard, MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "reduceActualBookingQuantity" })
  reduce(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
  ) {
    const bookingId = z.string().uuid().safeParse(id);
    const parsed = reduceSchema.safeParse(body);
    if (!bookingId.success || !parsed.success || !request.auth || !key?.trim() || key.length > 255) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.reduce(bookingId.data, request.auth.user.id, key.trim(), parsed.data);
  }
}
