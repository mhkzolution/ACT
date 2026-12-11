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
import { permits } from "../permissions/effective-permission";
import {
  DestinationCodeGuard,
  DestinationHistoryGuard,
  DestinationUpdateGuard,
  DestinationViewGuard,
} from "./destination.guards";
import { normalizeCountry, normalizeOptionalText, normalizePortCode, parseDestinationCode } from "./destination.rules";
import {
  DestinationCreatedDto,
  DestinationErrorDto,
  DestinationHistoryDto,
  DestinationInactivationDto,
  DestinationInactivationPreviewDto,
  DestinationListDto,
  DestinationRecordDto,
  MonthlyPoolReferenceDto,
  MonthlyPoolReferenceListDto,
} from "./destinations.dto";
import { DestinationsService, type DestinationWrite } from "./destinations.service";

const reasonSchema = z.string().trim().min(1).max(1000);
const versionSchema = z.number().int().min(1);
const textSchema = z.string().trim().min(1).max(200);

const writeSchema = z.object({
  name: textSchema,
  country: z.string().trim().min(2).max(2),
  portCode: z.string().max(40).nullable().optional(),
  portName: z.string().max(200).nullable().optional(),
});

const updateSchema = writeSchema.extend({
  reason: reasonSchema,
  version: versionSchema,
});

const codeSchema = z.object({
  code: z.string().trim().min(1).max(20),
  reason: reasonSchema,
  version: versionSchema,
});

const statusSchema = z.object({
  reason: reasonSchema,
  version: versionSchema,
  confirm: z.literal(true).optional(),
});

const poolSchema = z.object({
  status: z.enum(["active", "inactive"]),
});

const listSchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1).max(100),
});

const INVALID = { statusCode: 400, message: "Invalid request" };
const PORT_INVALID = { statusCode: 400, message: "Port code must be five letters or digits" };

@ApiTags("destinations")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class DestinationsController {
  constructor(private readonly destinations: DestinationsService) {}

  @Get("destinations")
  @UseGuards(DestinationViewGuard)
  @ApiOperation({ operationId: "listDestinations" })
  @ApiOkResponse({ type: DestinationListDto })
  @ApiUnauthorizedResponse({ type: DestinationErrorDto })
  @ApiForbiddenResponse({ type: DestinationErrorDto })
  list(
    @Req() request: AuthenticatedRequest,
    @Query() query: Record<string, string | string[] | undefined>,
  ): Promise<DestinationListDto> {
    const parsed = listSchema.safeParse({
      q: blank(query.q) ? undefined : query.q,
      status: blank(query.status) ? undefined : query.status,
      page: blank(query.page) ? 1 : query.page,
      limit: blank(query.limit) ? 20 : query.limit,
    });
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.destinations.list(parsed.data, { includeCodeWarning: seesCodeWarning(request) });
  }

  @Get("destinations/:id")
  @UseGuards(DestinationViewGuard)
  @ApiOperation({ operationId: "getDestination" })
  @ApiOkResponse({ type: DestinationRecordDto })
  @ApiNotFoundResponse({ type: DestinationErrorDto })
  get(@Param("id") id: string): Promise<DestinationRecordDto> {
    return this.destinations.get(uuid(id));
  }

  @Post("destinations")
  @HttpCode(200)
  @UseGuards(DestinationUpdateGuard)
  @ApiOperation({ operationId: "createDestination" })
  @ApiOkResponse({ type: DestinationCreatedDto })
  @ApiConflictResponse({ type: DestinationErrorDto })
  create(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<DestinationCreatedDto> {
    const parsed = writeSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.destinations.create(request.auth.user.id, writeInput(parsed.data), {
      includeCodeWarning: seesCodeWarning(request),
    });
  }

  @Patch("destinations/:id")
  @UseGuards(DestinationUpdateGuard)
  @ApiOperation({ operationId: "updateDestination" })
  @ApiOkResponse({ type: DestinationRecordDto })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DestinationRecordDto> {
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.destinations.update(request.auth.user.id, uuid(id), {
      ...patchInput(parsed.data),
      reason: parsed.data.reason,
      version: parsed.data.version,
    });
  }

  @Post("destinations/:id/code")
  @HttpCode(200)
  @UseGuards(DestinationCodeGuard)
  @ApiOperation({ operationId: "editDestinationCode" })
  @ApiOkResponse({ type: DestinationRecordDto })
  editCode(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DestinationRecordDto> {
    if (!request.auth) {
      throw new BadRequestException(INVALID);
    }
    const parsed = codeSchema.safeParse(body);
    if (!parsed.success) {
      const codeValue = recordField(body, "code");
      const numericCode = typeof codeValue === "string" ? parseDestinationCode(codeValue) : null;
      const reasonInvalid = parsed.error.issues.some((issue) => issue.path[0] === "reason");
      if (numericCode !== null && reasonInvalid) {
        throw new BadRequestException({ statusCode: 400, message: "Reason is required" });
      }
      if (numericCode === null) {
        throw new BadRequestException({
          statusCode: 400,
          message: "Destination code must be DST- followed by six digits",
        });
      }
      throw new BadRequestException(INVALID);
    }
    const numericCode = parseDestinationCode(parsed.data.code);
    if (numericCode === null) {
      throw new BadRequestException({
        statusCode: 400,
        message: "Destination code must be DST- followed by six digits",
      });
    }
    return this.destinations.editCode(request.auth.user.id, uuid(id), {
      numericCode,
      reason: parsed.data.reason,
      version: parsed.data.version,
    });
  }

  @Get("destinations/:id/inactivation-preview")
  @UseGuards(DestinationUpdateGuard)
  @ApiOperation({ operationId: "previewDestinationInactivation" })
  @ApiOkResponse({ type: DestinationInactivationPreviewDto })
  preview(@Param("id") id: string): Promise<DestinationInactivationPreviewDto> {
    return this.destinations.inactivationPreview(uuid(id));
  }

  @Post("destinations/:id/inactivate")
  @HttpCode(200)
  @UseGuards(DestinationUpdateGuard)
  @ApiOperation({ operationId: "inactivateDestination" })
  @ApiOkResponse({ type: DestinationInactivationDto })
  inactivate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DestinationInactivationDto> {
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success || !request.auth || parsed.data.confirm !== true) {
      throw new BadRequestException(INVALID);
    }
    return this.destinations.inactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Post("destinations/:id/reactivate")
  @HttpCode(200)
  @UseGuards(DestinationUpdateGuard)
  @ApiOperation({ operationId: "reactivateDestination" })
  @ApiOkResponse({ type: DestinationRecordDto })
  reactivate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DestinationRecordDto> {
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.destinations.reactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Get("destinations/:id/history")
  @UseGuards(DestinationHistoryGuard)
  @ApiOperation({ operationId: "listDestinationHistory" })
  @ApiOkResponse({ type: DestinationHistoryDto })
  history(@Param("id") id: string): Promise<DestinationHistoryDto> {
    return this.destinations.history(uuid(id));
  }

  @Post("destinations/:id/monthly-pool-references")
  @HttpCode(200)
  @UseGuards(DestinationUpdateGuard)
  @ApiOperation({ operationId: "createMonthlyPoolReference" })
  @ApiOkResponse({ type: MonthlyPoolReferenceDto })
  createPool(
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<MonthlyPoolReferenceDto> {
    const parsed = poolSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.destinations.createPoolReference(uuid(id), parsed.data.status);
  }

  @Get("destinations/:id/monthly-pool-references")
  @UseGuards(DestinationViewGuard)
  @ApiOperation({ operationId: "listMonthlyPoolReferences" })
  @ApiOkResponse({ type: MonthlyPoolReferenceListDto })
  listPools(@Param("id") id: string): Promise<MonthlyPoolReferenceListDto> {
    return this.destinations.listPoolReferences(uuid(id));
  }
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
  if (typeof value !== "object" || value === null || !(key in value)) {
    return undefined;
  }
  return (value as Record<string, unknown>)[key];
}

function patchInput(input: {
  name: string;
  country: string;
  portCode?: string | null;
  portName?: string | null;
}): {
  name: string;
  country: string;
  portCode?: string | null;
  portName?: string | null;
} {
  const country = normalizeCountry(input.country);
  if (!country) {
    throw new BadRequestException(INVALID);
  }
  let portCode: string | null | undefined;
  if (input.portCode !== undefined) {
    const normalized = normalizePortCode(input.portCode);
    if (normalized === "invalid") {
      throw new BadRequestException(PORT_INVALID);
    }
    portCode = normalized;
  }
  let portName: string | null | undefined;
  if (input.portName !== undefined) {
    portName = normalizeOptionalText(input.portName);
    if (portName && portName.length > 200) {
      throw new BadRequestException(INVALID);
    }
  }
  return {
    name: input.name.trim(),
    country,
    portCode,
    portName,
  };
}

function seesCodeWarning(request: AuthenticatedRequest): boolean {
  const effect = request.auth?.permissions["destination.code_update"] ?? "missing";
  return permits(request.auth?.user.role, effect, "manage");
}

function writeInput(input: {
  name: string;
  country: string;
  portCode?: string | null;
  portName?: string | null;
}): DestinationWrite {
  const country = normalizeCountry(input.country);
  const portCode = normalizePortCode(input.portCode);
  if (!country || portCode === "invalid") {
    throw new BadRequestException(portCode === "invalid" ? PORT_INVALID : INVALID);
  }
  const portName = normalizeOptionalText(input.portName);
  if (portName && portName.length > 200) {
    throw new BadRequestException(INVALID);
  }
  return {
    name: input.name.trim(),
    country,
    portCode,
    portName,
  };
}
