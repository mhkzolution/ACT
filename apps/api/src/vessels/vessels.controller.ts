import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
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
import { VesselHistoryGuard, VesselUpdateGuard, VesselViewGuard } from "./vessel.guards";
import { normalizeVesselCode, normalizeVesselName } from "./vessel.rules";
import {
  VesselErrorDto,
  VesselHistoryDto,
  VesselInactivationDto,
  VesselInactivationPreviewDto,
  VesselListDto,
  VesselRecordDto,
} from "./vessels.dto";
import { VesselsService } from "./vessels.service";

const reasonSchema = z.string().trim().min(1).max(1000);
const versionSchema = z.number().int().min(1);

const createSchema = z.object({
  code: z.string().max(80).optional(),
  name: z.string().max(400).optional(),
  carrierId: z.string().uuid().optional(),
});

const updateSchema = z.object({
  code: z.string().max(80).optional(),
  name: z.string().max(400).optional(),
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
  carrierId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1).max(100),
});

const INVALID = { statusCode: 400, message: "Invalid request" };
const CODE_INVALID = {
  statusCode: 400,
  message: "Vessel code must be 1 to 32 letters, digits, or hyphens",
};
const NAME_INVALID = { statusCode: 400, message: "Vessel name is required" };
const CARRIER_REQUIRED = { statusCode: 400, message: "Carrier is required" };
const CARRIER_IMMUTABLE = { statusCode: 400, message: "Carrier cannot be changed" };
const REASON_REQUIRED = { statusCode: 400, message: "Reason is required" };
const CONFIRM_REQUIRED = { statusCode: 400, message: "Confirmation is required" };

@ApiTags("vessels")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class VesselsController {
  constructor(private readonly vessels: VesselsService) {}

  @Get("vessels")
  @UseGuards(VesselViewGuard)
  @ApiOperation({ operationId: "listVessels" })
  @ApiOkResponse({ type: VesselListDto })
  @ApiUnauthorizedResponse({ type: VesselErrorDto })
  @ApiForbiddenResponse({ type: VesselErrorDto })
  list(@Query() query: Record<string, string | string[] | undefined>): Promise<VesselListDto> {
    const parsed = listSchema.safeParse({
      q: blank(query.q) ? undefined : query.q,
      status: blank(query.status) ? undefined : query.status,
      carrierId: blank(query.carrierId) ? undefined : query.carrierId,
      page: blank(query.page) ? 1 : query.page,
      limit: blank(query.limit) ? 20 : query.limit,
    });
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.vessels.list(parsed.data);
  }

  @Get("vessels/:id")
  @UseGuards(VesselViewGuard)
  @ApiOperation({ operationId: "getVessel" })
  @ApiOkResponse({ type: VesselRecordDto })
  @ApiNotFoundResponse({ type: VesselErrorDto })
  get(@Param("id") id: string): Promise<VesselRecordDto> {
    return this.vessels.get(uuid(id));
  }

  @Post("vessels")
  @HttpCode(200)
  @UseGuards(VesselUpdateGuard)
  @ApiOperation({ operationId: "createVessel" })
  @ApiOkResponse({ type: VesselRecordDto })
  @ApiConflictResponse({ type: VesselErrorDto })
  create(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<VesselRecordDto> {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    if (!parsed.data.carrierId) {
      throw new BadRequestException(CARRIER_REQUIRED);
    }
    const code = normalizeVesselCode(parsed.data.code ?? null);
    const name = normalizeVesselName(parsed.data.name ?? "");
    if (!code) {
      throw new BadRequestException(CODE_INVALID);
    }
    if (!name) {
      throw new BadRequestException(NAME_INVALID);
    }
    return this.vessels.create(request.auth.user.id, {
      code,
      name,
      carrierId: parsed.data.carrierId,
    });
  }

  @Patch("vessels/:id")
  @UseGuards(VesselUpdateGuard)
  @ApiOperation({ operationId: "updateVessel" })
  @ApiOkResponse({ type: VesselRecordDto })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<VesselRecordDto> {
    if (hasOwn(body, "carrierId")) {
      throw new BadRequestException(CARRIER_IMMUTABLE);
    }
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      if (reasonMissing(body)) {
        throw new BadRequestException(REASON_REQUIRED);
      }
      throw new BadRequestException(INVALID);
    }
    const suppliedCode = hasOwn(body, "code");
    const code = suppliedCode ? normalizeVesselCode(parsed.data.code ?? null) : null;
    const name = normalizeVesselName(parsed.data.name ?? "");
    if (suppliedCode && !code) {
      throw new BadRequestException(CODE_INVALID);
    }
    if (!name) {
      throw new BadRequestException(NAME_INVALID);
    }
    return this.vessels.update(request.auth.user.id, uuid(id), {
      name,
      code,
      suppliedCode,
      reason: parsed.data.reason,
      version: parsed.data.version,
    });
  }

  @Get("vessels/:id/inactivation-preview")
  @UseGuards(VesselUpdateGuard)
  @ApiOperation({ operationId: "previewVesselInactivation" })
  @ApiOkResponse({ type: VesselInactivationPreviewDto })
  @ApiNotFoundResponse({ type: VesselErrorDto })
  preview(@Param("id") id: string): Promise<VesselInactivationPreviewDto> {
    return this.vessels.inactivationPreview(uuid(id));
  }

  @Post("vessels/:id/inactivate")
  @HttpCode(200)
  @UseGuards(VesselUpdateGuard)
  @ApiOperation({ operationId: "inactivateVessel" })
  @ApiOkResponse({ type: VesselInactivationDto })
  inactivate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<VesselRecordDto> {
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
    return this.vessels.inactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Post("vessels/:id/reactivate")
  @HttpCode(200)
  @UseGuards(VesselUpdateGuard)
  @ApiOperation({ operationId: "reactivateVessel" })
  @ApiOkResponse({ type: VesselRecordDto })
  reactivate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<VesselRecordDto> {
    const parsed = reactivateSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      if (reasonMissing(body)) {
        throw new BadRequestException(REASON_REQUIRED);
      }
      throw new BadRequestException(INVALID);
    }
    return this.vessels.reactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Get("vessels/:id/history")
  @UseGuards(VesselHistoryGuard)
  @ApiOperation({ operationId: "listVesselHistory" })
  @ApiOkResponse({ type: VesselHistoryDto })
  @ApiForbiddenResponse({ type: VesselErrorDto })
  history(@Param("id") id: string): Promise<VesselHistoryDto> {
    return this.vessels.history(uuid(id));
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
