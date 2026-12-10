import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { DocTaskManageGuard, FreightBookingUpdateGuard, FreightBookingViewGuard } from "./freight-booking.guards";
import { parseFreightListQuery } from "./freight-booking.rules";
import { FreightBookingsService, requireIdempotencyKey } from "./freight-bookings.service";

const INVALID = { statusCode: 400, message: "Invalid request" };
const uuid = z.string().uuid();
const optionalId = uuid.nullable().optional();

const bookingFields = z.object({
  customerId: uuid,
  voyageId: uuid,
  bookingNumber: z.string().max(200).nullable().optional(),
  shipperId: optionalId,
  consigneeId: optionalId,
  customerContactId: optionalId,
  shipperContactId: optionalId,
  consigneeContactId: optionalId,
}).strict();

const createSchema = bookingFields.extend({
  containers: z.array(z.object({ containerNumber: z.string() }).strict()).min(1),
}).strict();

const updateSchema = bookingFields.partial().extend({
  version: z.number().int().positive(),
  reason: z.string().trim().min(1).max(500),
}).strict();

const cancelSchema = z.object({
  version: z.number().int().positive(),
  reason: z.string().trim().min(1).max(500),
}).strict();

const taskSchema = z.object({
  version: z.number().int().positive(),
  reason: z.string().trim().min(1).max(500),
  status: z.enum(["pending", "completed"]),
  completedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  documentNumber: z.string().max(200).nullable().optional(),
  remarks: z.string().max(2000).nullable().optional(),
}).strict();

@ApiTags("freight-bookings")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class FreightBookingsController {
  constructor(private readonly bookings: FreightBookingsService) {}

  @Get("freight-bookings")
  @UseGuards(FreightBookingViewGuard)
  @ApiOperation({ operationId: "listFreightBookings" })
  list(@Query() query: Record<string, string | undefined>) {
    const parsed = parseFreightListQuery({
      q: blank(query.q) ? undefined : query.q,
      status: blank(query.status) ? undefined : query.status,
      page: blank(query.page) ? undefined : query.page,
      limit: blank(query.limit) ? undefined : query.limit,
    });
    if (!parsed.ok) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.list(parsed);
  }

  @Post("freight-bookings")
  @HttpCode(201)
  @UseGuards(FreightBookingUpdateGuard)
  @ApiOperation({ operationId: "createFreightBooking" })
  create(
    @Req() request: AuthenticatedRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.create(actor(request), requireIdempotencyKey(idempotencyKey), parsed.data);
  }

  @Get("freight-bookings/:id")
  @UseGuards(FreightBookingViewGuard)
  @ApiOperation({ operationId: "getFreightBooking" })
  get(@Param("id") id: string) {
    return this.bookings.get(parseId(id));
  }

  @Patch("freight-bookings/:id")
  @UseGuards(FreightBookingUpdateGuard)
  @ApiOperation({ operationId: "updateFreightBooking" })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.update(parseId(id), actor(request), requireIdempotencyKey(idempotencyKey), parsed.data);
  }

  @Post("freight-bookings/:id/cancel")
  @HttpCode(200)
  @UseGuards(FreightBookingUpdateGuard)
  @ApiOperation({ operationId: "cancelFreightBooking" })
  cancel(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = cancelSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.cancel(parseId(id), actor(request), requireIdempotencyKey(idempotencyKey), parsed.data);
  }

  @Get("freight-bookings/:id/history")
  @UseGuards(FreightBookingViewGuard)
  @ApiOperation({ operationId: "getFreightBookingHistory" })
  history(@Param("id") id: string) {
    return this.bookings.history(parseId(id));
  }

  @Get("freight-bookings/:id/tasks")
  @UseGuards(DocTaskManageGuard)
  @ApiOperation({ operationId: "listFreightBookingTasks" })
  tasks(@Param("id") id: string) {
    return this.bookings.tasks(parseId(id));
  }

  @Get("doc-tasks/:id")
  @UseGuards(DocTaskManageGuard)
  @ApiOperation({ operationId: "getDocTask" })
  task(@Param("id") id: string) {
    return this.bookings.task(parseId(id));
  }

  @Patch("doc-tasks/:id")
  @UseGuards(DocTaskManageGuard)
  @ApiOperation({ operationId: "updateDocTask" })
  updateTask(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = taskSchema.safeParse(body);
    if (!parsed.success || (parsed.data.completedOn && !calendarDate(parsed.data.completedOn))) {
      throw new BadRequestException(INVALID);
    }
    return this.bookings.updateTask(parseId(id), actor(request), requireIdempotencyKey(idempotencyKey), parsed.data);
  }
}

function actor(request: AuthenticatedRequest): string {
  if (!request.auth) {
    throw new BadRequestException(INVALID);
  }
  return request.auth.user.id;
}

function parseId(value: string): string {
  const parsed = uuid.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException(INVALID);
  }
  return parsed.data;
}

function blank(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

function calendarDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}
