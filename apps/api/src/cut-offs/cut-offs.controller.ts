import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { CutoffCreateGuard, CutoffDeleteGuard, CutoffReadGuard, CutoffUpdateGuard } from "./cutoff.guards";
import { CUTOFF_TYPES, parseCutoffInstant } from "./cutoff.rules";
import { CutoffsService, requireIdempotencyKey } from "./cut-offs.service";

const INVALID = { statusCode: 400, message: "Invalid request" };
const uuid = z.string().uuid();
const reason = z.string().trim().min(1).max(1000);
const cutoffType = z.enum(CUTOFF_TYPES);

const createSchema = z.object({
  cutoffType,
  cutoffAt: z.string(),
  reason,
}).strict();

const updateSchema = createSchema.extend({
  version: z.number().int().positive(),
}).strict();

const deleteSchema = z.object({
  reason,
  version: z.number().int().positive(),
}).strict();

@ApiTags("cut-offs")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class CutoffsController {
  constructor(private readonly cutoffs: CutoffsService) {}

  @Get("voyages/:voyageId/cut-offs")
  @UseGuards(CutoffReadGuard)
  @ApiOperation({ operationId: "listVoyageCutoffs" })
  list(@Param("voyageId") voyageId: string) {
    return this.cutoffs.list(parseId(voyageId));
  }

  @Get("voyages/:voyageId/cut-offs/deleted")
  @UseGuards(CutoffReadGuard)
  @ApiOperation({ operationId: "listDeletedVoyageCutoffs" })
  listDeleted(@Param("voyageId") voyageId: string) {
    return this.cutoffs.listDeleted(parseId(voyageId));
  }

  @Post("voyages/:voyageId/cut-offs")
  @HttpCode(201)
  @UseGuards(CutoffCreateGuard)
  @ApiOperation({ operationId: "createVoyageCutoff" })
  create(
    @Req() request: AuthenticatedRequest,
    @Param("voyageId") voyageId: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = createSchema.safeParse(body);
    const cutoffAt = parsed.success ? parseCutoffInstant(parsed.data.cutoffAt) : null;
    if (!parsed.success || !cutoffAt) {
      throw new BadRequestException(INVALID);
    }
    return this.cutoffs.create(actor(request), requireIdempotencyKey(idempotencyKey), parseId(voyageId), {
      cutoffType: parsed.data.cutoffType,
      cutoffAt,
      reason: parsed.data.reason.trim(),
    });
  }

  @Get("cut-offs/:id")
  @UseGuards(CutoffReadGuard)
  @ApiOperation({ operationId: "getCutoff" })
  get(@Param("id") id: string) {
    return this.cutoffs.get(parseId(id));
  }

  @Get("cut-offs/:id/history")
  @UseGuards(CutoffReadGuard)
  @ApiOperation({ operationId: "getCutoffHistory" })
  history(@Param("id") id: string) {
    return this.cutoffs.history(parseId(id));
  }

  @Patch("cut-offs/:id")
  @UseGuards(CutoffUpdateGuard)
  @ApiOperation({ operationId: "updateCutoff" })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = updateSchema.safeParse(body);
    const cutoffAt = parsed.success ? parseCutoffInstant(parsed.data.cutoffAt) : null;
    if (!parsed.success || !cutoffAt) {
      throw new BadRequestException(INVALID);
    }
    return this.cutoffs.update(parseId(id), actor(request), requireIdempotencyKey(idempotencyKey), {
      cutoffType: parsed.data.cutoffType,
      cutoffAt,
      reason: parsed.data.reason.trim(),
      version: parsed.data.version,
    });
  }

  @Post("cut-offs/:id/delete")
  @HttpCode(200)
  @UseGuards(CutoffDeleteGuard)
  @ApiOperation({ operationId: "deleteCutoff" })
  remove(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.cutoffs.remove(parseId(id), actor(request), requireIdempotencyKey(idempotencyKey), {
      reason: parsed.data.reason.trim(),
      version: parsed.data.version,
    });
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
