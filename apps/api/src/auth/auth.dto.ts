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

export class InvalidRequestDto {
  @ApiProperty({ enum: [400] })
  statusCode!: 400;

  @ApiProperty({ enum: ["Invalid request"] })
  message!: "Invalid request";
}

export class AuthFailureDto {
  @ApiProperty({ enum: [401] })
  statusCode!: 401;

  @ApiProperty({ enum: ["Invalid email or password"] })
  message!: "Invalid email or password";
}

export class TooManyRequestsDto {
  @ApiProperty({ enum: [429] })
  statusCode!: 429;

  @ApiProperty({ enum: ["Too many requests"] })
  message!: "Too many requests";
}

export class ServiceUnavailableDto {
  @ApiProperty({ enum: [503] })
  statusCode!: 503;

  @ApiProperty({ enum: ["Service unavailable"] })
  message!: "Service unavailable";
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
