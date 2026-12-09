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
import { ContactHistoryGuard, ContactUpdateGuard, ContactViewGuard } from "../parties/party.guards";
import { PartyHistoryDto, PartyInactivationPreviewDto } from "../parties/parties.dto";
import { normalizeOptionalText } from "../parties/party.rules";
import { ContactsService } from "./contacts.service";

const INVALID = { statusCode: 400, message: "Invalid request" };
const reasonSchema = z.string().trim().min(1).max(1000);
const versionSchema = z.number().int().min(1);
const optionalText = z.string().max(200).nullable().optional();

const createSchema = z.object({
  parentType: z.enum(["customer", "shipper", "consignee"]),
  parentId: z.string().uuid(),
  contactName: z.string().trim().min(1).max(200),
  position: optionalText,
  department: optionalText,
  phone: z.string().max(50).nullable().optional(),
  mobile: z.string().max(50).nullable().optional(),
  email: z.string().max(320).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

const updateSchema = createSchema.omit({ parentType: true, parentId: true }).extend({
  reason: reasonSchema,
  version: versionSchema,
});

const inactivateSchema = z.object({
  reason: reasonSchema,
  version: versionSchema,
  confirm: z.literal(true),
  confirmAgain: z.literal(true),
});

const reactivateSchema = z.object({ reason: reasonSchema, version: versionSchema });

const listSchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
  parentType: z.enum(["customer", "shipper", "consignee"]).optional(),
  parentId: z.string().uuid().optional(),
  status: z.enum(["active", "inactive"]).optional(),
  includeInactive: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1).max(100),
});

@ApiTags("contacts")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Get("contacts")
  @UseGuards(ContactViewGuard)
  @ApiOperation({ operationId: "listContacts" })
  list(@Query() query: Record<string, string | undefined>) {
    const parsed = listSchema.safeParse({
      q: blank(query.q) ? undefined : query.q,
      parentType: blank(query.parentType) ? undefined : query.parentType,
      parentId: blank(query.parentId) ? undefined : query.parentId,
      status: blank(query.status) ? undefined : query.status,
      includeInactive: blank(query.includeInactive) ? undefined : query.includeInactive,
      page: blank(query.page) ? 1 : query.page,
      limit: blank(query.limit) ? 20 : query.limit,
    });
    if (!parsed.success) throw new BadRequestException(INVALID);
    return this.contacts.list({
      ...parsed.data,
      includeInactive: parsed.data.includeInactive === "true",
    });
  }

  @Get("contacts/:id")
  @UseGuards(ContactViewGuard)
  @ApiOperation({ operationId: "getContact" })
  get(@Param("id") id: string) {
    return this.contacts.get(uuid(id));
  }

  @Post("contacts")
  @HttpCode(200)
  @UseGuards(ContactUpdateGuard)
  @ApiOperation({ operationId: "createContact" })
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.contacts.create(request.auth.user.id, {
      parentType: parsed.data.parentType,
      parentId: parsed.data.parentId,
      contactName: parsed.data.contactName.trim(),
      position: normalizeOptionalText(parsed.data.position),
      department: normalizeOptionalText(parsed.data.department),
      phone: normalizeOptionalText(parsed.data.phone),
      mobile: normalizeOptionalText(parsed.data.mobile),
      email: normalizeOptionalText(parsed.data.email),
      notes: normalizeOptionalText(parsed.data.notes),
    });
  }

  @Patch("contacts/:id")
  @UseGuards(ContactUpdateGuard)
  @ApiOperation({ operationId: "updateContact" })
  update(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.contacts.update(request.auth.user.id, uuid(id), {
      contactName: parsed.data.contactName.trim(),
      position: normalizeOptionalText(parsed.data.position),
      department: normalizeOptionalText(parsed.data.department),
      phone: normalizeOptionalText(parsed.data.phone),
      mobile: normalizeOptionalText(parsed.data.mobile),
      email: normalizeOptionalText(parsed.data.email),
      notes: normalizeOptionalText(parsed.data.notes),
      reason: parsed.data.reason,
      version: parsed.data.version,
    });
  }

  @Get("contacts/:id/inactivation-preview")
  @UseGuards(ContactUpdateGuard)
  @ApiOperation({ operationId: "previewContactInactivation" })
  @ApiOkResponse({ type: PartyInactivationPreviewDto })
  preview(@Param("id") id: string) {
    return this.contacts.inactivationPreview(uuid(id));
  }

  @Post("contacts/:id/inactivate")
  @HttpCode(200)
  @UseGuards(ContactUpdateGuard)
  @ApiOperation({ operationId: "inactivateContact" })
  inactivate(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = inactivateSchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.contacts.inactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Post("contacts/:id/reactivate")
  @HttpCode(200)
  @UseGuards(ContactUpdateGuard)
  @ApiOperation({ operationId: "reactivateContact" })
  reactivate(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() body: unknown) {
    const parsed = reactivateSchema.safeParse(body);
    if (!parsed.success || !request.auth) throw new BadRequestException(INVALID);
    return this.contacts.reactivate(request.auth.user.id, uuid(id), parsed.data);
  }

  @Get("contacts/:id/history")
  @UseGuards(ContactHistoryGuard)
  @ApiOperation({ operationId: "listContactHistory" })
  @ApiOkResponse({ type: PartyHistoryDto })
  history(@Param("id") id: string) {
    return this.contacts.history(uuid(id));
  }
}

function blank(value: string | undefined): boolean {
  return value === undefined || value === "";
}

function uuid(value: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) throw new BadRequestException(INVALID);
  return parsed.data;
}
