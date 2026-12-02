import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { UserErrorDto } from "../users/users.dto";
import { PermissionGuard } from "./permission.guard";
import { PermissionsResponseDto } from "./permissions.dto";
import { PermissionsService } from "./permissions.service";
import { RequirePermission } from "./require-permission.decorator";

@ApiTags("permissions")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, PermissionGuard)
@RequirePermission("security.manage")
@Controller({ version: "1" })
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  @Get("permissions")
  @ApiOperation({ operationId: "listPermissions" })
  @ApiOkResponse({ type: PermissionsResponseDto })
  @ApiUnauthorizedResponse({ type: UserErrorDto })
  @ApiForbiddenResponse({ type: UserErrorDto })
  list(): Promise<PermissionsResponseDto> {
    return this.permissions.list() as Promise<PermissionsResponseDto>;
  }
}
