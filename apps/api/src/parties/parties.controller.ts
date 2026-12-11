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
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { permits } from "../permissions/effective-permission";
import {
  ConsigneeCodeGuard,
  ConsigneeHistoryGuard,
  ConsigneeUpdateGuard,
  ConsigneeViewGuard,
  CustomerCodeGuard,
  CustomerHistoryGuard,
  CustomerUpdateGuard,
  CustomerViewGuard,
  ShipperCodeGuard,
  ShipperHistoryGuard,
  ShipperUpdateGuard,
  ShipperViewGuard,
} from "./party.guards";
import { normalizeCountry, normalizeOptionalText, normalizeTaxId, parsePartyCode, type PartyKind } from "./party.rules";
import { PartyErrorDto, PartyHistoryDto, PartyInactivationPreviewDto, PartyListDto, PartyRecordDto } from "./parties.dto";
import { PartiesService, type PartyWrite } from "./parties.service";

const reasonSchema = z.string().trim().min(1).max(1000);
const versionSchema = z.number().int().min(1);
const requiredText = z.string().trim().min(1).max(200);
const INVALID = { statusCode: 400, message: "Invalid request" };
const TAX_INVALID = { statusCode: 400, message: "Tax ID must contain digits only" };

const writeShape = {
  companyName: requiredText,
  taxId: z.string().max(128).nullable().optional(),
  address: requiredText,
  subDistrict: requiredText,
  district: requiredText,
  province: requiredText,
  postalCode: z.string().trim().min(1).max(32),
  country: z.string().trim().min(2).max(2),
  phone: z.string().max(50).nullable().optional(),
  email: z.string().max(320).nullable().optional(),
};

const customerWriteSchema = z.object({
  ...writeShape,
  afdsCustomerCode: z.string().max(64).nullable().optional(),
  acknowledgeNameMatch: z.boolean().optional(),
  acknowledgeTaxReview: z.boolean().optional(),
});

const partyWriteSchema = z.object(writeShape);

const updateCustomerSchema = customerWriteSchema.extend({ reason: reasonSchema, version: versionSchema });
const updatePartySchema = partyWriteSchema.extend({ reason: reasonSchema, version: versionSchema });

const inactivateSchema = z.object({
  reason: reasonSchema,
  version: versionSchema,
  confirm: z.literal(true),
  confirmAgain: z.literal(true),
});

const reactivateSchema = z.object({ reason: reasonSchema, version: versionSchema });

const listSchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1).max(100),
});

@ApiTags("customers")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class CustomersController {
  constructor(private readonly parties: PartiesService) {}

  @Get("customers")
  @UseGuards(CustomerViewGuard)
  @ApiOperation({ operationId: "listCustomers" })
  @ApiOkResponse({ type: PartyListDto })
  list(@Req() request: AuthenticatedRequest, @Query() query: Record<string, string | undefined>) {
    return this.parties.list("customer", parseList(query), { includeCodeWarning: canCode(request, "customer") });
  }

  @Get("customers/:id")
  @UseGuards(CustomerViewGuard)
  @ApiOperation({ operationId: "getCustomer" })
  @ApiOkResponse({ type: PartyRecordDto })
  get(@Param("id") id: string) {
    return this.parties.get("customer", uuid(id));
  }

  @Post("customers")
  @HttpCode(200)
  @UseGuards(CustomerUpdateGuard)
  @ApiOperation({ operationId: "createCustomer" })
  @ApiOkResponse({ type: PartyRecordDto })
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = customerWriteSchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.parties.create("customer", request.auth.user.id, writeInput("customer", parsed.data), parsed.data, {
      includeCodeWarning: canCode(request, "customer"),
    });
  }

  @Patch("customers/:id")
  @UseGuards(CustomerUpdateGuard)
  @ApiOperation({ operationId: "updateCustomer" })
  @ApiOkResponse({ type: PartyRecordDto })
  update(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = updateCustomerSchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.parties.update(
      "customer",
      request.auth.user.id,
      uuid(id),
      { ...writeInput("customer", parsed.data), reason: parsed.data.reason, version: parsed.data.version },
      parsed.data,
    );
  }

  @Post("customers/:id/code")
  @HttpCode(200)
  @UseGuards(CustomerCodeGuard)
  @ApiOperation({ operationId: "editCustomerCode" })
  @ApiOkResponse({ type: PartyRecordDto })
  editCode(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    return editCode(this.parties, "customer", request, id, body);
  }

  @Get("customers/:id/inactivation-preview")
  @UseGuards(CustomerUpdateGuard)
  @ApiOperation({ operationId: "previewCustomerInactivation" })
  @ApiOkResponse({ type: PartyInactivationPreviewDto })
  preview(@Param("id") id: string) {
    return this.parties.inactivationPreview("customer", uuid(id));
  }

  @Post("customers/:id/inactivate")
  @HttpCode(200)
  @UseGuards(CustomerUpdateGuard)
  @ApiOperation({ operationId: "inactivateCustomer" })
  inactivate(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    return changeStatus(this.parties, "customer", "inactivate", request, id, body);
  }

  @Post("customers/:id/reactivate")
  @HttpCode(200)
  @UseGuards(CustomerUpdateGuard)
  @ApiOperation({ operationId: "reactivateCustomer" })
  reactivate(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    return changeStatus(this.parties, "customer", "reactivate", request, id, body);
  }

  @Get("customers/:id/history")
  @UseGuards(CustomerHistoryGuard)
  @ApiOperation({ operationId: "listCustomerHistory" })
  @ApiOkResponse({ type: PartyHistoryDto })
  history(@Param("id") id: string) {
    return this.parties.history("customer", uuid(id));
  }
}

@ApiTags("shippers")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class ShippersController {
  constructor(private readonly parties: PartiesService) {}

  @Get("shippers")
  @UseGuards(ShipperViewGuard)
  @ApiOperation({ operationId: "listShippers" })
  @ApiOkResponse({ type: PartyListDto })
  list(@Req() request: AuthenticatedRequest, @Query() query: Record<string, string | undefined>) {
    return this.parties.list("shipper", parseList(query), { includeCodeWarning: canCode(request, "shipper") });
  }

  @Get("shippers/:id")
  @UseGuards(ShipperViewGuard)
  @ApiOperation({ operationId: "getShipper" })
  @ApiOkResponse({ type: PartyRecordDto })
  get(@Param("id") id: string) {
    return this.parties.get("shipper", uuid(id));
  }

  @Post("shippers")
  @HttpCode(200)
  @UseGuards(ShipperUpdateGuard)
  @ApiOperation({ operationId: "createShipper" })
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = partyWriteSchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.parties.create("shipper", request.auth.user.id, writeInput("shipper", parsed.data), {}, {
      includeCodeWarning: canCode(request, "shipper"),
    });
  }

  @Patch("shippers/:id")
  @UseGuards(ShipperUpdateGuard)
  @ApiOperation({ operationId: "updateShipper" })
  update(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = updatePartySchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.parties.update(
      "shipper",
      request.auth.user.id,
      uuid(id),
      { ...writeInput("shipper", parsed.data), reason: parsed.data.reason, version: parsed.data.version },
      {},
    );
  }

  @Post("shippers/:id/code")
  @HttpCode(200)
  @UseGuards(ShipperCodeGuard)
  @ApiOperation({ operationId: "editShipperCode" })
  editCode(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    return editCode(this.parties, "shipper", request, id, body);
  }

  @Get("shippers/:id/inactivation-preview")
  @UseGuards(ShipperUpdateGuard)
  @ApiOperation({ operationId: "previewShipperInactivation" })
  @ApiOkResponse({ type: PartyInactivationPreviewDto })
  preview(@Param("id") id: string) {
    return this.parties.inactivationPreview("shipper", uuid(id));
  }

  @Post("shippers/:id/inactivate")
  @HttpCode(200)
  @UseGuards(ShipperUpdateGuard)
  @ApiOperation({ operationId: "inactivateShipper" })
  inactivate(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    return changeStatus(this.parties, "shipper", "inactivate", request, id, body);
  }

  @Post("shippers/:id/reactivate")
  @HttpCode(200)
  @UseGuards(ShipperUpdateGuard)
  @ApiOperation({ operationId: "reactivateShipper" })
  reactivate(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    return changeStatus(this.parties, "shipper", "reactivate", request, id, body);
  }

  @Get("shippers/:id/history")
  @UseGuards(ShipperHistoryGuard)
  @ApiOperation({ operationId: "listShipperHistory" })
  @ApiOkResponse({ type: PartyHistoryDto })
  history(@Param("id") id: string) {
    return this.parties.history("shipper", uuid(id));
  }
}

@ApiTags("consignees")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class ConsigneesController {
  constructor(private readonly parties: PartiesService) {}

  @Get("consignees")
  @UseGuards(ConsigneeViewGuard)
  @ApiOperation({ operationId: "listConsignees" })
  @ApiOkResponse({ type: PartyListDto })
  list(@Req() request: AuthenticatedRequest, @Query() query: Record<string, string | undefined>) {
    return this.parties.list("consignee", parseList(query), { includeCodeWarning: canCode(request, "consignee") });
  }

  @Get("consignees/:id")
  @UseGuards(ConsigneeViewGuard)
  @ApiOperation({ operationId: "getConsignee" })
  @ApiOkResponse({ type: PartyRecordDto })
  get(@Param("id") id: string) {
    return this.parties.get("consignee", uuid(id));
  }

  @Post("consignees")
  @HttpCode(200)
  @UseGuards(ConsigneeUpdateGuard)
  @ApiOperation({ operationId: "createConsignee" })
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = partyWriteSchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.parties.create("consignee", request.auth.user.id, writeInput("consignee", parsed.data), {}, {
      includeCodeWarning: canCode(request, "consignee"),
    });
  }

  @Patch("consignees/:id")
  @UseGuards(ConsigneeUpdateGuard)
  @ApiOperation({ operationId: "updateConsignee" })
  update(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = updatePartySchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.parties.update(
      "consignee",
      request.auth.user.id,
      uuid(id),
      { ...writeInput("consignee", parsed.data), reason: parsed.data.reason, version: parsed.data.version },
      {},
    );
  }

  @Post("consignees/:id/code")
  @HttpCode(200)
  @UseGuards(ConsigneeCodeGuard)
  @ApiOperation({ operationId: "editConsigneeCode" })
  editCode(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    return editCode(this.parties, "consignee", request, id, body);
  }

  @Get("consignees/:id/inactivation-preview")
  @UseGuards(ConsigneeUpdateGuard)
  @ApiOperation({ operationId: "previewConsigneeInactivation" })
  @ApiOkResponse({ type: PartyInactivationPreviewDto })
  preview(@Param("id") id: string) {
    return this.parties.inactivationPreview("consignee", uuid(id));
  }

  @Post("consignees/:id/inactivate")
  @HttpCode(200)
  @UseGuards(ConsigneeUpdateGuard)
  @ApiOperation({ operationId: "inactivateConsignee" })
  inactivate(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    return changeStatus(this.parties, "consignee", "inactivate", request, id, body);
  }

  @Post("consignees/:id/reactivate")
  @HttpCode(200)
  @UseGuards(ConsigneeUpdateGuard)
  @ApiOperation({ operationId: "reactivateConsignee" })
  reactivate(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    return changeStatus(this.parties, "consignee", "reactivate", request, id, body);
  }

  @Get("consignees/:id/history")
  @UseGuards(ConsigneeHistoryGuard)
  @ApiOperation({ operationId: "listConsigneeHistory" })
  @ApiOkResponse({ type: PartyHistoryDto })
  history(@Param("id") id: string) {
    return this.parties.history("consignee", uuid(id));
  }
}

function canCode(request: AuthenticatedRequest, kind: PartyKind): boolean {
  const effect = request.auth?.permissions[`${kind}.code_update`] ?? "missing";
  return permits(request.auth?.user.role, effect, "manage");
}

function parseList(query: Record<string, string | undefined>) {
  const parsed = listSchema.safeParse({
    q: blank(query.q) ? undefined : query.q,
    status: blank(query.status) ? undefined : query.status,
    page: blank(query.page) ? 1 : query.page,
    limit: blank(query.limit) ? 20 : query.limit,
  });
  if (!parsed.success) throw new BadRequestException(INVALID);
  return parsed.data;
}

function writeInput(
  kind: PartyKind,
  input: {
    companyName: string;
    taxId?: string | null;
    afdsCustomerCode?: string | null;
    address: string;
    subDistrict: string;
    district: string;
    province: string;
    postalCode: string;
    country: string;
    phone?: string | null;
    email?: string | null;
  },
): PartyWrite {
  const country = normalizeCountry(input.country);
  if (!country) throw new BadRequestException(INVALID);
  const tax = normalizeTaxId(input.taxId);
  if ("error" in tax) throw new BadRequestException(TAX_INVALID);
  return {
    companyName: input.companyName.trim(),
    taxId: tax.taxId,
    afdsCustomerCode: kind === "customer" ? normalizeOptionalText(input.afdsCustomerCode) : null,
    address: input.address.trim(),
    subDistrict: input.subDistrict.trim(),
    district: input.district.trim(),
    province: input.province.trim(),
    postalCode: input.postalCode.trim(),
    country,
    phone: normalizeOptionalText(input.phone),
    email: normalizeOptionalText(input.email),
  };
}

function editCode(
  parties: PartiesService,
  kind: PartyKind,
  request: AuthenticatedRequest,
  id: string,
  body: unknown,
) {
  if (!request.auth) throw new BadRequestException(INVALID);
  const parsed = z.object({ code: z.string().trim().min(1).max(20), reason: reasonSchema, version: versionSchema }).safeParse(body);
  const numericCode = typeof body === "object" && body && "code" in body && typeof body.code === "string"
    ? parsePartyCode(kind, body.code)
    : null;
  if (!parsed.success) {
    if (numericCode === null) {
      throw new BadRequestException({
        statusCode: 400,
        message: `${label(kind)} code must be ${prefix(kind)} followed by six digits`,
      });
    }
    throw new BadRequestException({ statusCode: 400, message: "Reason is required" });
  }
  if (parsePartyCode(kind, parsed.data.code) === null) {
    throw new BadRequestException({
      statusCode: 400,
      message: `${label(kind)} code must be ${prefix(kind)} followed by six digits`,
    });
  }
  return parties.editCode(kind, request.auth.user.id, uuid(id), {
    numericCode: parsePartyCode(kind, parsed.data.code) as number,
    reason: parsed.data.reason,
    version: parsed.data.version,
  });
}

function changeStatus(
  parties: PartiesService,
  kind: PartyKind,
  action: "inactivate" | "reactivate",
  request: AuthenticatedRequest,
  id: string,
  body: unknown,
) {
  const parsed = (action === "inactivate" ? inactivateSchema : reactivateSchema).safeParse(body);
  if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
  const input = { reason: parsed.data.reason, version: parsed.data.version };
  return action === "inactivate"
    ? parties.inactivate(kind, request.auth.user.id, uuid(id), input)
    : parties.reactivate(kind, request.auth.user.id, uuid(id), input);
}

function label(kind: PartyKind): string {
  if (kind === "customer") return "Customer";
  if (kind === "shipper") return "Shipper";
  return "Consignee";
}

function prefix(kind: PartyKind): string {
  if (kind === "customer") return "CUS-";
  if (kind === "shipper") return "SHP-";
  return "CNE-";
}

function blank(value: string | undefined): boolean {
  return value === undefined || value === "";
}

function uuid(value: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) throw new BadRequestException(INVALID);
  return parsed.data;
}

void PartyErrorDto;
