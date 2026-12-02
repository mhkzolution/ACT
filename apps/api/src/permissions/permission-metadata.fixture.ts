import { Controller, Get, Module, UseGuards } from "@nestjs/common";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { AuthModule } from "../auth/auth.module";
import { PermissionGuard } from "./permission.guard";
import { RequirePermission } from "./require-permission.decorator";

@Controller({ version: "1" })
export class PermissionMetadataController {
  @Get("permission-metadata-missing")
  @UseGuards(AccessTokenGuard, PermissionGuard)
  missing(): { ok: true } {
    return { ok: true };
  }

  @Get("permission-metadata-empty")
  @UseGuards(AccessTokenGuard, PermissionGuard)
  @RequirePermission("")
  empty(): { ok: true } {
    return { ok: true };
  }
}

@Module({
  imports: [AuthModule],
  controllers: [PermissionMetadataController],
  providers: [PermissionGuard],
})
export class PermissionMetadataModule {}
