import { ApiProperty } from "@nestjs/swagger";

export class UserRecordDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  email!: string;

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

export class UserErrorDto {
  @ApiProperty()
  statusCode!: number;

  @ApiProperty()
  message!: string;
}
