import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { MonthlyPoolUpdateGuard, MonthlyPoolViewGuard } from "./monthly-pool.guards";
import { CancelService } from "./cancel.command";
import { ConfirmService } from "./confirm.command";
import { ReleaseService } from "./release.command";
import { ReserveService } from "./reserve.command";
import { CancelResultDto, ConfirmResultDto, ReleaseResultDto, SpareBookingErrorDto, SpareBookingListDto, SpareBookingRecordDto, ReserveResultDto } from "./spare-bookings.dto";
import { SpareBookingsService } from "./spare-bookings.service";

const INVALID = { statusCode: 400, message: "Invalid request" };
const reserveSchema = z.object({
  monthlyPoolId: z.string().uuid(),
  lines: z.array(z.object({
    voyageId: z.string().uuid(),
    containerType: z.enum(["20GP", "40DC", "40HC"]),
    quantity: z.number().int().min(1),
  }).strict()).min(1),
}).strict();
const emptyCommandSchema = z.object({}).strict();
const cancelSchema = z.object({
  reason: z.string().trim().min(1),
}).strict();
const createSchema = emptyCommandSchema;
const listSchema = z.object({
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1).max(100),
});

@ApiTags("spare-bookings")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class SpareBookingsController {
  constructor(
    private readonly bookings: SpareBookingsService,
    private readonly reserveService: ReserveService,
    private readonly confirmService: ConfirmService,
    private readonly releaseService: ReleaseService,
    private readonly cancelService: CancelService,
  ) {}

  @Get("spare-bookings")
  @UseGuards(MonthlyPoolViewGuard)
  @ApiOperation({ operationId: "listSpareBookings" })
  @ApiOkResponse({ type: SpareBookingListDto })
  @ApiUnauthorizedResponse({ type: SpareBookingErrorDto })
  @ApiForbiddenResponse({ type: SpareBookingErrorDto })
  list(@Query() query: Record<string, string | string[] | undefined>): Promise<SpareBookingListDto> {
    const parsed = listSchema.safeParse({
      page: blank(query.page) ? 1 : query.page,
      limit: blank(query.limit) ? 20 : query.limit,
    });
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.list(parsed.data);
  }

  @Post("spare-bookings")
  @HttpCode(200)
  @UseGuards(MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "createSpareBooking" })
  @ApiOkResponse({ type: SpareBookingRecordDto })
  @ApiUnauthorizedResponse({ type: SpareBookingErrorDto })
  @ApiForbiddenResponse({ type: SpareBookingErrorDto })
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown): Promise<SpareBookingRecordDto> {
    const parsed = createSchema.safeParse(body ?? {});
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.create(request.auth.user.id);
  }

  @Post("spare-bookings/:id/reserve")
  @HttpCode(200)
  @UseGuards(MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "reserveSpareBooking" })
  @ApiOkResponse({ type: ReserveResultDto })
  @ApiUnauthorizedResponse({ type: SpareBookingErrorDto })
  @ApiForbiddenResponse({ type: SpareBookingErrorDto })
  @ApiNotFoundResponse({ type: SpareBookingErrorDto })
  reserve(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ReserveResultDto> {
    const bookingId = z.string().uuid().safeParse(id);
    const parsed = reserveSchema.safeParse(body);
    const key = idempotencyKey?.trim() ?? "";
    if (!bookingId.success || !parsed.success || !request.auth || key.length === 0 || key.length > 255) {
      throw new BadRequestException(INVALID);
    }
    return this.reserveService.reserve(bookingId.data, request.auth.user.id, key, parsed.data);
  }

  @Post("spare-bookings/:id/confirm")
  @HttpCode(200)
  @UseGuards(MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "confirmSpareBooking" })
  @ApiOkResponse({ type: ConfirmResultDto })
  @ApiUnauthorizedResponse({ type: SpareBookingErrorDto })
  @ApiForbiddenResponse({ type: SpareBookingErrorDto })
  @ApiNotFoundResponse({ type: SpareBookingErrorDto })
  confirm(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ConfirmResultDto> {
    const bookingId = z.string().uuid().safeParse(id);
    const parsed = emptyCommandSchema.safeParse(body ?? {});
    const key = idempotencyKey?.trim() ?? "";
    if (!bookingId.success || !parsed.success || !request.auth || key.length === 0 || key.length > 255) {
      throw new BadRequestException(INVALID);
    }
    return this.confirmService.confirm(bookingId.data, request.auth.user.id, key);
  }

  @Post("spare-bookings/:id/cancel")
  @HttpCode(200)
  @UseGuards(MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "cancelSpareBooking" })
  @ApiOkResponse({ type: CancelResultDto })
  @ApiUnauthorizedResponse({ type: SpareBookingErrorDto })
  @ApiForbiddenResponse({ type: SpareBookingErrorDto })
  @ApiNotFoundResponse({ type: SpareBookingErrorDto })
  cancel(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<CancelResultDto> {
    const bookingId = z.string().uuid().safeParse(id);
    const parsed = cancelSchema.safeParse(body);
    const key = idempotencyKey?.trim() ?? "";
    if (!bookingId.success || !parsed.success || !request.auth || key.length === 0 || key.length > 255) {
      throw new BadRequestException(INVALID);
    }
    return this.cancelService.cancel(bookingId.data, request.auth.user.id, key, parsed.data.reason);
  }

  @Post("allocations/:id/release")
  @HttpCode(200)
  @UseGuards(MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "releaseAllocation" })
  @ApiOkResponse({ type: ReleaseResultDto })
  @ApiUnauthorizedResponse({ type: SpareBookingErrorDto })
  @ApiForbiddenResponse({ type: SpareBookingErrorDto })
  @ApiNotFoundResponse({ type: SpareBookingErrorDto })
  release(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ReleaseResultDto> {
    const allocationId = z.string().uuid().safeParse(id);
    const parsed = emptyCommandSchema.safeParse(body ?? {});
    const key = idempotencyKey?.trim() ?? "";
    if (!allocationId.success || !parsed.success || !request.auth || key.length === 0 || key.length > 255) {
      throw new BadRequestException(INVALID);
    }
    return this.releaseService.release(allocationId.data, request.auth.user.id, key);
  }

  @Get("spare-bookings/:id/history")
  @UseGuards(MonthlyPoolViewGuard)
  @ApiOperation({ operationId: "getSpareBookingHistory" })
  @ApiUnauthorizedResponse({ type: SpareBookingErrorDto })
  @ApiForbiddenResponse({ type: SpareBookingErrorDto })
  @ApiNotFoundResponse({ type: SpareBookingErrorDto })
  bookingHistory(@Param("id") id: string): Promise<{ items: unknown[] }> {
    return this.bookings.history(uuid(id));
  }

  @Get("allocations/:id/history")
  @UseGuards(MonthlyPoolViewGuard)
  @ApiOperation({ operationId: "getAllocationHistory" })
  @ApiUnauthorizedResponse({ type: SpareBookingErrorDto })
  @ApiForbiddenResponse({ type: SpareBookingErrorDto })
  @ApiNotFoundResponse({ type: SpareBookingErrorDto })
  allocationHistory(@Param("id") id: string): Promise<{ items: unknown[] }> {
    return this.bookings.allocationHistory(uuid(id));
  }

  @Get("spare-bookings/:id")
  @UseGuards(MonthlyPoolViewGuard)
  @ApiOperation({ operationId: "getSpareBooking" })
  @ApiOkResponse({ type: SpareBookingRecordDto })
  @ApiUnauthorizedResponse({ type: SpareBookingErrorDto })
  @ApiForbiddenResponse({ type: SpareBookingErrorDto })
  @ApiNotFoundResponse({ type: SpareBookingErrorDto })
  get(@Param("id") id: string): Promise<SpareBookingRecordDto> {
    const parsed = z.string().uuid().safeParse(id);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.get(parsed.data);
  }
}

function uuid(value: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException(INVALID);
  }
  return parsed.data;
}

function blank(value: string | string[] | undefined): boolean {
  return value === undefined || value === "" || Array.isArray(value);
}
