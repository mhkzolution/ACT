import { BadRequestException, Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse, ApiForbiddenResponse } from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { RoleRecordDto, UserErrorDto, UserListDto } from "./users.dto";
import { UsersManageGuard } from "./users-manage.guard";
import { UsersService } from "./users.service";

const listSchema = z.object({
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1),
  sort: z.literal("email"),
  order: z.enum(["asc", "desc"]),
});

@ApiTags("users")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, UsersManageGuard)
@Controller({ version: "1" })
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get("users")
  @ApiOperation({ operationId: "listUsers" })
  @ApiOkResponse({ type: UserListDto })
  @ApiUnauthorizedResponse({ type: UserErrorDto })
  @ApiForbiddenResponse({ type: UserErrorDto })
  list(@Query() query: Record<string, string | string[] | undefined>): Promise<UserListDto> {
    const parsed = listSchema.safeParse({
      page: blank(query.page) ? 1 : query.page,
      limit: blank(query.limit) ? 20 : query.limit,
      sort: blank(query.sort) ? "email" : query.sort,
      order: blank(query.order) ? "asc" : query.order,
    });
    if (!parsed.success) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    return this.users.list(parsed.data);
  }

  @Get("roles")
  @ApiOperation({ operationId: "listRoles" })
  @ApiOkResponse({ type: [RoleRecordDto] })
  @ApiUnauthorizedResponse({ type: UserErrorDto })
  @ApiForbiddenResponse({ type: UserErrorDto })
  roles(): Promise<RoleRecordDto[]> {
    return this.users.roles();
  }
}

function blank(value: string | string[] | undefined): boolean {
  return value === undefined || value === "";
}
