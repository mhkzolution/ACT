import { ApiProperty } from "@nestjs/swagger";
import { ROLE_CODES, type PermissionEffect } from "./effective-permission";

export class PermissionEffectDto {
  @ApiProperty({ enum: ROLE_CODES })
  role!: (typeof ROLE_CODES)[number];

  @ApiProperty({ enum: ["manage", "view", "deny"] })
  effect!: PermissionEffect;
}

export class PermissionEntryDto {
  @ApiProperty()
  key!: string;

  @ApiProperty()
  resource!: string;

  @ApiProperty()
  action!: string;

  @ApiProperty({ type: [PermissionEffectDto] })
  effects!: PermissionEffectDto[];
}

export class PermissionsResponseDto {
  @ApiProperty({ type: [PermissionEntryDto] })
  permissions!: PermissionEntryDto[];
}
