import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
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
import {
  ChangeUserRoleDto,
  CreateUserDto,
  RoleRecordDto,
  UpdateUserDto,
  UserErrorDto,
  UserListDto,
  UserRecordDto,
  UserVersionDto,
} from "./users.dto";
import { UsersManageGuard } from "./users-manage.guard";
import { UsersService } from "./users.service";

const profileName = z.string().trim().min(1).max(200);

export const createUserBody = z.object({
  firstName: profileName,
  lastName: profileName,
  nickname: profileName,
  email: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(1024),
  role: z.enum(["SUPER_ADMIN", "ADMIN", "CS", "DOC"]),
});

export const updateUserBody = z.object({
  email: z.string().trim().min(1).max(320),
  version: z.number().int().min(1),
  firstName: profileName.optional(),
  lastName: profileName.optional(),
  nickname: profileName.optional(),
});

const userIdSchema = z.string().uuid();

const versionSchema = z.object({
  version: z.number().int().min(1),
});

const roleChangeSchema = z.object({
  role: z.enum(["SUPER_ADMIN", "ADMIN", "CS", "DOC"]),
  version: z.number().int().min(1),
});

const listSchema = z.object({
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1).max(100),
  sort: z.literal("email"),
  order: z.enum(["asc", "desc"]),
  email: z.string().optional(),
  role: z.enum(["SUPER_ADMIN", "ADMIN", "CS", "DOC"]).optional(),
  status: z.enum(["active", "inactive"]).optional(),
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
      email: blank(query.email) ? undefined : query.email,
      role: blank(query.role) ? undefined : query.role,
      status: blank(query.status) ? undefined : query.status,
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

  @Post("users")
  @HttpCode(200)
  @ApiOperation({ operationId: "createUser" })
  @ApiOkResponse({ type: UserRecordDto })
  @ApiConflictResponse({ type: UserErrorDto })
  create(@Req() request: AuthenticatedRequest, @Body() body: CreateUserDto): Promise<UserRecordDto> {
    const parsed = createUserBody.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    return this.users.create(request.auth.user.id, parsed.data);
  }

  @Patch("users/:id")
  @ApiOperation({ operationId: "updateUser" })
  @ApiOkResponse({ type: UserRecordDto })
  @ApiNotFoundResponse({ type: UserErrorDto })
  @ApiConflictResponse({ type: UserErrorDto })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: UpdateUserDto,
  ): Promise<UserRecordDto> {
    const parsedId = userIdSchema.safeParse(id);
    const parsed = updateUserBody.safeParse(body);
    if (!parsedId.success || !parsed.success || !request.auth) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    return this.users.updateEmail(request.auth.user.id, parsedId.data, parsed.data);
  }

  @Post("users/:id/activate")
  @HttpCode(200)
  @ApiOperation({ operationId: "activateUser" })
  @ApiOkResponse({ type: UserRecordDto })
  activate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: UserVersionDto,
  ): Promise<UserRecordDto> {
    return this.changeStatus(request, id, body, "active");
  }

  @Post("users/:id/deactivate")
  @HttpCode(200)
  @ApiOperation({ operationId: "deactivateUser" })
  @ApiOkResponse({ type: UserRecordDto })
  deactivate(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: UserVersionDto,
  ): Promise<UserRecordDto> {
    return this.changeStatus(request, id, body, "inactive");
  }

  @Put("users/:id/role")
  @ApiOperation({ operationId: "changeUserRole" })
  @ApiOkResponse({ type: UserRecordDto })
  changeRole(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: ChangeUserRoleDto,
  ): Promise<UserRecordDto> {
    const parsedId = userIdSchema.safeParse(id);
    const parsed = roleChangeSchema.safeParse(body);
    if (!parsedId.success || !parsed.success || !request.auth) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    return this.users.changeRole(request.auth.user.id, parsedId.data, parsed.data.version, parsed.data.role);
  }

  private changeStatus(
    request: AuthenticatedRequest,
    id: string,
    body: UserVersionDto,
    status: "active" | "inactive",
  ): Promise<UserRecordDto> {
    const parsedId = userIdSchema.safeParse(id);
    const parsed = versionSchema.safeParse(body);
    if (!parsedId.success || !parsed.success || !request.auth) {
      throw new BadRequestException({ statusCode: 400, message: "Invalid request" });
    }
    return this.users.setStatus(request.auth.user.id, parsedId.data, parsed.data.version, status);
  }
}

function blank(value: string | string[] | undefined): boolean {
  return value === undefined || value === "";
}
