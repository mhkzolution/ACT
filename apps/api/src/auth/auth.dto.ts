import { ApiProperty } from "@nestjs/swagger";

export class LoginRequestDto {
  @ApiProperty({ example: "user@act.local" })
  email!: string;

  @ApiProperty()
  password!: string;
}

export class RefreshRequestDto {
  @ApiProperty()
  refreshToken!: string;
}

export class AuthUserDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ example: "CS" })
  role!: string;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";
}

export class AuthSessionDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty()
  refreshToken!: string;

  @ApiProperty({ example: 900 })
  expiresIn!: number;

  @ApiProperty({ type: AuthUserDto })
  user!: AuthUserDto;
}

export class CurrentSessionDto {
  @ApiProperty({ type: AuthUserDto })
  user!: AuthUserDto;

  @ApiProperty({
    type: "object",
    additionalProperties: { enum: ["manage", "view", "deny"] },
  })
  permissions!: Record<string, "manage" | "view" | "deny">;
}
