import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { MonthlyPoolUpdateGuard } from "../spare-space/monthly-pool.guards";
import { VoyageHistoryGuard, VoyageUpdateGuard, VoyageViewGuard } from "./voyage.guards";
import { VoyageReplacementService } from "./voyage-replacement.command";
import { normalizeVoyageNumber, parseEtd } from "./voyage.rules";
import { VoyageErrorDto, VoyageHistoryDto, VoyageListDto, VoyageRecordDto } from "./voyages.dto";
import { VoyagesService } from "./voyages.service";

const reasonSchema = z.string().trim().min(1).max(1000);
const versionSchema = z.number().int().min(1);

const createSchema = z.object({
  voyageNumber: z.string().max(40).optional(),
  vesselId: z.string().uuid().optional(),
  etd: z.string().nullable().optional(),
});

const updateSchema = z.object({
  voyageNumber: z.string().max(40).optional(),
  etd: z.string().nullable().optional(),
  reason: reasonSchema,
  version: versionSchema,
});

const inactivateSchema = z.object({
  reason: reasonSchema,
  version: versionSchema,
  confirm: z.literal(true),
});

const reactivateSchema = z.object({
  reason: reasonSchema,
  version: versionSchema,
});

const listSchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  vesselId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1).max(100),
});

const INVALID = { statusCode: 400, message: "Invalid request" };
const NUMBER_INVALID = {
  statusCode: 400,
  message: "Voyage number must be 1 to 16 letters or digits",
};
const VESSEL_REQUIRED = { statusCode: 400, message: "Vessel is required" };
const VESSEL_IMMUTABLE = { statusCode: 400, message: "Vessel cannot be changed" };
const ETD_INVALID = { statusCode: 400, message: "ETD format is invalid" };
const REASON_REQUIRED = { statusCode: 400, message: "Reason is required" };
const CONFIRM_REQUIRED = { statusCode: 400, message: "Confirmation is required" };

@ApiTags("voyages")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class VoyagesController {
  constructor(
    private readonly voyages: VoyagesService,
    private readonly replacements: VoyageReplacementService,
  ) {}

  @Get("voyages")
  @UseGuards(VoyageViewGuard)
  @ApiOperation({ operationId: "listVoyages" })
  @ApiOkResponse({ type: VoyageListDto })
  @ApiUnauthorizedResponse({ type: VoyageErrorDto })
  @ApiForbiddenResponse({ type: VoyageErrorDto })
  list(@Query() query: Record<string, string | string[] | undefined>): Promise<VoyageListDto> {
    const parsed = listSchema.safeParse({
      q: blank(query.q) ? undefined : query.q,
      status: blank(query.status) ? undefined : query.status,
      vesselId: blank(query.vesselId) ? undefined : query.vesselId,
      page: blank(query.page) ? 1 : query.page,
      limit: blank(query.limit) ? 20 : query.limit,
    });
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.voyages.list(parsed.data);
  }

  @Get("voyages/:id")
  @UseGuards(VoyageViewGuard)
  @ApiOperation({ operationId: "getVoyage" })
  @ApiOkResponse({ type: VoyageRecordDto })
  @ApiNotFoundResponse({ type: VoyageErrorDto })
  get(@Param("id") id: string): Promise<VoyageRecordDto> {
    return this.voyages.get(uuid(id));
  }

  @Post("voyages")
  @HttpCode(200)
  @UseGuards(VoyageUpdateGuard)
  @ApiOperation({ operationId: "createVoyage" })
  @ApiOkResponse({ type: VoyageRecordDto })
  @ApiConflictResponse({ type: VoyageErrorDto })
  create(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<VoyageRecordDto> {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    if (!parsed.data.vesselId) {
      throw new BadRequestException(VESSEL_REQUIRED);
    }
    const voyageNumber = normalizeVoyageNumber(parsed.data.voyageNumber ?? null);
    if (!voyageNumber) {
      throw new BadRequestException(NUMBER_INVALID);
    }
    const etd = parseEtd(parsed.data.etd);
    if (etd === "invalid") {
      throw new BadRequestException(ETD_INVALID);
    }
    return this.voyages.create(request.auth.user.id, {
      voyageNumber,
      vesselId: parsed.data.vesselId,
      etd,
    });
  }

  @Patch("voyages/:id")
  @UseGuards(VoyageUpdateGuard)
  @ApiOperation({ operationId: "updateVoyage" })
  @ApiOkResponse({ type: VoyageRecordDto })
  @ApiConflictResponse({ type: VoyageErrorDto })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<VoyageRecordDto> {
    if (hasOwn(body, "vesselId")) {
      throw new BadRequestException(VESSEL_IMMUTABLE);
    }
    if (hasOwn(body, "carrierId")) {
      throw new BadRequestException(INVALID);
    }
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      if (reasonMissing(body)) {
        throw new BadRequestException(REASON_REQUIRED);
      }
      throw new BadRequestException(INVALID);
    }
    const suppliedNumber = hasOwn(body, "voyageNumber");
    const voyageNumber = suppliedNumber ? normalizeVoyageNumber(parsed.data.voyageNumber ?? null) : null;
    if (suppliedNumber && !voyageNumber) {
      throw new BadRequestException(NUMBER_INVALID);
    }
    const suppliedEtd = hasOwn(body, "etd");
    const etd = suppliedEtd ? parseEtd(parsed.data.etd) : null;
    if (etd === "invalid") {
      throw new BadRequestException(ETD_INVALID);
    }
    return this.voyages.update(request.auth.user.id, uuid(id), {
      voyageNumber,
      suppliedNumber,
      etd,
      suppliedEtd,
      reason: parsed.data.reason,
      version: parsed.data.version,
    });
  }

  @Post("voyages/:id/replacement")
  @HttpCode(200)
  @UseGuards(VoyageUpdateGuard, MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "replaceVoyageAllocations" })
  @ApiOkResponse({ type: VoyageRecordDto })
  replace(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = z.object({
      targetVoyageId: z.string().uuid(),
      reason: reasonSchema,
      version: versionSchema,
    }).safeParse(body);
    const key = idempotencyKey?.trim() ?? "";
    if (!parsed.success || !request.auth || key.length === 0 || key.length > 255) {
      if (reasonMissing(body)) {
        throw new BadRequestException(REASON_REQUIRED);
      }
      throw new BadRequestException(INVALID);
    }
    return this.replacements.replace(uuid(id), request.auth.user.id, key, parsed.data);
  }

  @Post("voyages/:id/inactivate")
  @HttpCode(200)
  @UseGuards(VoyageUpdateGuard)
  @ApiOperation({ operationId: "inactivateVoyage" })
  @ApiOkResponse({ type: VoyageRecordDto })
  inactivate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<VoyageRecordDto> {
    const parsed = inactivateSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      if (reasonMissing(body)) {
        throw new BadRequestException(REASON_REQUIRED);
      }
      if (!hasOwn(body, "confirm") || recordField(body, "confirm") !== true) {
        throw new BadRequestException(CONFIRM_REQUIRED);
      }
      throw new BadRequestException(INVALID);
    }
    return this.voyages.inactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Post("voyages/:id/reactivate")
  @HttpCode(200)
  @UseGuards(VoyageUpdateGuard)
  @ApiOperation({ operationId: "reactivateVoyage" })
  @ApiOkResponse({ type: VoyageRecordDto })
  reactivate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<VoyageRecordDto> {
    const parsed = reactivateSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      if (reasonMissing(body)) {
        throw new BadRequestException(REASON_REQUIRED);
      }
      throw new BadRequestException(INVALID);
    }
    return this.voyages.reactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Get("voyages/:id/history")
  @UseGuards(VoyageHistoryGuard)
  @ApiOperation({ operationId: "listVoyageHistory" })
  @ApiOkResponse({ type: VoyageHistoryDto })
  @ApiForbiddenResponse({ type: VoyageErrorDto })
  history(@Param("id") id: string): Promise<VoyageHistoryDto> {
    return this.voyages.history(uuid(id));
  }
}

function reasonMissing(body: unknown): boolean {
  const reason = recordField(body, "reason");
  return typeof reason !== "string" || reason.trim().length === 0;
}

function hasOwn(value: unknown, key: string): boolean {
  return typeof value === "object" && value !== null && Object.prototype.hasOwnProperty.call(value, key);
}

function blank(value: string | string[] | undefined): boolean {
  return value === undefined || value === "";
}

function uuid(value: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException(INVALID);
  }
  return parsed.data;
}

function recordField(value: unknown, key: string): unknown {
  if (!hasOwn(value, key)) {
    return undefined;
  }
  return (value as Record<string, unknown>)[key];
}