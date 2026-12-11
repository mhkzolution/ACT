import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class UserRecordDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ nullable: true, type: String })
  firstName!: string | null;

  @ApiProperty({ nullable: true, type: String })
  lastName!: string | null;

  @ApiProperty({ nullable: true, type: String })
  nickname!: string | null;

  @ApiProperty({ example: "CS" })
  role!: string;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class UserListDto {
  @ApiProperty({ type: [UserRecordDto] })
  items!: UserRecordDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty()
  total!: number;
}

export class RoleRecordDto {
  @ApiProperty({ example: "ADMIN" })
  code!: string;

  @ApiProperty({ example: "Admin" })
  name!: string;
}

export class CreateUserDto {
  @ApiProperty({ example: "Ada" })
  firstName!: string;

  @ApiProperty({ example: "Lovelace" })
  lastName!: string;

  @ApiProperty({ example: "Addy" })
  nickname!: string;

  @ApiProperty({ example: "user@act.local" })
  email!: string;

  @ApiProperty()
  password!: string;

  @ApiProperty({ enum: ["SUPER_ADMIN", "ADMIN", "CS", "DOC"] })
  role!: "SUPER_ADMIN" | "ADMIN" | "CS" | "DOC";
}

export class UserVersionDto {
  @ApiProperty({ example: 1 })
  version!: number;
}

export class ChangeUserRoleDto {
  @ApiProperty({ enum: ["SUPER_ADMIN", "ADMIN", "CS", "DOC"] })
  role!: "SUPER_ADMIN" | "ADMIN" | "CS" | "DOC";

  @ApiProperty({ example: 1 })
  version!: number;
}

export class UpdateUserDto {
  @ApiProperty({ example: "new@act.local" })
  email!: string;

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiPropertyOptional({ example: "Ada" })
  firstName?: string;

  @ApiPropertyOptional({ example: "Lovelace" })
  lastName?: string;

  @ApiPropertyOptional({ example: "Addy" })
  nickname?: string;
}

export class UserErrorDto {
  @ApiProperty()
  statusCode!: number;

  @ApiProperty()
  message!: string;
}
