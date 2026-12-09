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
import { CarrierHistoryGuard, CarrierUpdateGuard, CarrierViewGuard } from "./carrier.guards";
import {
  normalizeCarrierCode,
  normalizeCarrierName,
  normalizeEmail,
  normalizeOptionalCarrierText,
  normalizePhone,
  normalizeScac,
} from "./carrier.rules";
import {
  CarrierErrorDto,
  CarrierHistoryDto,
  CarrierInactivationDto,
  CarrierInactivationPreviewDto,
  CarrierListDto,
  CarrierRecordDto,
} from "./carriers.dto";
import { CarriersService, type CarrierWrite } from "./carriers.service";

const reasonSchema = z.string().trim().min(1).max(1000);
const versionSchema = z.number().int().min(1);
const optionalText = z.string().max(500).nullable().optional();

const createSchema = z.object({
  code: z.string().max(80).optional(),
  name: z.string().max(400).optional(),
  scac: optionalText,
  contactName: optionalText,
  email: optionalText,
  phone: optionalText,
  address: optionalText,
});

const updateSchema = createSchema.omit({ code: true }).extend({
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
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1).max(100),
});

const INVALID = { statusCode: 400, message: "Invalid request" };
const CODE_INVALID = {
  statusCode: 400,
  message: "Carrier code must be 1 to 32 letters, digits, or hyphens",
};
const NAME_INVALID = { statusCode: 400, message: "Carrier name is required" };
const SCAC_INVALID = { statusCode: 400, message: "SCAC must be four letters or digits" };
const EMAIL_INVALID = { statusCode: 400, message: "Email format is invalid" };
const PHONE_INVALID = { statusCode: 400, message: "Phone contains unsupported characters" };
const REASON_REQUIRED = { statusCode: 400, message: "Reason is required" };
const CONFIRM_REQUIRED = { statusCode: 400, message: "Confirmation is required" };
const CODE_IMMUTABLE = { statusCode: 400, message: "Carrier code cannot be changed" };

@ApiTags("carriers")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class CarriersController {
  constructor(private readonly carriers: CarriersService) {}

  @Get("carriers")
  @UseGuards(CarrierViewGuard)
  @ApiOperation({ operationId: "listCarriers" })
  @ApiOkResponse({ type: CarrierListDto })
  @ApiUnauthorizedResponse({ type: CarrierErrorDto })
  @ApiForbiddenResponse({ type: CarrierErrorDto })
  list(@Query() query: Record<string, string | string[] | undefined>): Promise<CarrierListDto> {
    const parsed = listSchema.safeParse({
      q: blank(query.q) ? undefined : query.q,
      status: blank(query.status) ? undefined : query.status,
      page: blank(query.page) ? 1 : query.page,
      limit: blank(query.limit) ? 20 : query.limit,
    });
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.carriers.list(parsed.data);
  }

  @Get("carriers/:id")
  @UseGuards(CarrierViewGuard)
  @ApiOperation({ operationId: "getCarrier" })
  @ApiOkResponse({ type: CarrierRecordDto })
  @ApiNotFoundResponse({ type: CarrierErrorDto })
  get(@Param("id") id: string): Promise<CarrierRecordDto> {
    return this.carriers.get(uuid(id));
  }

  @Post("carriers")
  @HttpCode(200)
  @UseGuards(CarrierUpdateGuard)
  @ApiOperation({ operationId: "createCarrier" })
  @ApiOkResponse({ type: CarrierRecordDto })
  @ApiConflictResponse({ type: CarrierErrorDto })
  create(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<CarrierRecordDto> {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    const code = normalizeCarrierCode(parsed.data.code ?? null);
    const fields = writeFields({ ...parsed.data, name: parsed.data.name ?? "" });
    if (!code) {
      throw new BadRequestException(CODE_INVALID);
    }
    return this.carriers.create(request.auth.user.id, code, fields);
  }

  @Patch("carriers/:id")
  @UseGuards(CarrierUpdateGuard)
  @ApiOperation({ operationId: "updateCarrier" })
  @ApiOkResponse({ type: CarrierRecordDto })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<CarrierRecordDto> {
    if (hasOwn(body, "code")) {
      throw new BadRequestException(CODE_IMMUTABLE);
    }
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      if (reasonMissing(body)) {
        throw new BadRequestException(REASON_REQUIRED);
      }
      throw new BadRequestException(INVALID);
    }
    const fields = writeFields({ ...parsed.data, name: parsed.data.name ?? "" });
    return this.carriers.update(request.auth.user.id, uuid(id), {
      ...fields,
      reason: parsed.data.reason,
      version: parsed.data.version,
      supplied: suppliedOptional(body),
    });
  }

  @Get("carriers/:id/inactivation-preview")
  @UseGuards(CarrierUpdateGuard)
  @ApiOperation({ operationId: "previewCarrierInactivation" })
  @ApiOkResponse({ type: CarrierInactivationPreviewDto })
  @ApiNotFoundResponse({ type: CarrierErrorDto })
  preview(@Param("id") id: string): Promise<CarrierInactivationPreviewDto> {
    return this.carriers.inactivationPreview(uuid(id));
  }

  @Post("carriers/:id/inactivate")
  @HttpCode(200)
  @UseGuards(CarrierUpdateGuard)
  @ApiOperation({ operationId: "inactivateCarrier" })
  @ApiOkResponse({ type: CarrierInactivationDto })
  inactivate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<CarrierRecordDto> {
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
    return this.carriers.inactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Post("carriers/:id/reactivate")
  @HttpCode(200)
  @UseGuards(CarrierUpdateGuard)
  @ApiOperation({ operationId: "reactivateCarrier" })
  @ApiOkResponse({ type: CarrierRecordDto })
  reactivate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<CarrierRecordDto> {
    const parsed = reactivateSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      if (reasonMissing(body)) {
        throw new BadRequestException(REASON_REQUIRED);
      }
      throw new BadRequestException(INVALID);
    }
    return this.carriers.reactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Get("carriers/:id/history")
  @UseGuards(CarrierHistoryGuard)
  @ApiOperation({ operationId: "listCarrierHistory" })
  @ApiOkResponse({ type: CarrierHistoryDto })
  @ApiForbiddenResponse({ type: CarrierErrorDto })
  history(@Param("id") id: string): Promise<CarrierHistoryDto> {
    return this.carriers.history(uuid(id));
  }
}

function writeFields(input: {
  name: string;
  scac?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
}): CarrierWrite {
  const name = normalizeCarrierName(input.name);
  if (!name) {
    throw new BadRequestException(NAME_INVALID);
  }
  const scac = normalizeScac(input.scac);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const contactName = normalizeOptionalCarrierText(input.contactName, 200);
  const address = normalizeOptionalCarrierText(input.address, 500);
  if (scac === "invalid") {
    throw new BadRequestException(SCAC_INVALID);
  }
  if (email === "invalid") {
    throw new BadRequestException(EMAIL_INVALID);
  }
  if (phone === "invalid") {
    throw new BadRequestException(PHONE_INVALID);
  }
  if (contactName === "invalid" || address === "invalid") {
    throw new BadRequestException(INVALID);
  }
  return { name, scac, contactName, email, phone, address };
}

function suppliedOptional(body: unknown): Partial<Record<keyof CarrierWrite, true>> {
  return {
    ...(hasOwn(body, "scac") ? { scac: true } : {}),
    ...(hasOwn(body, "contactName") ? { contactName: true } : {}),
    ...(hasOwn(body, "email") ? { email: true } : {}),
    ...(hasOwn(body, "phone") ? { phone: true } : {}),
    ...(hasOwn(body, "address") ? { address: true } : {}),
  };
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
