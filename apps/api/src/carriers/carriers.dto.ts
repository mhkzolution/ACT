import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class CarrierErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: "Invalid request" })
  message!: string;
}

export class CarrierRecordDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: "AB-001" })
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ nullable: true, example: "AB12" })
  scac!: string | null;

  @ApiPropertyOptional({ nullable: true })
  contactName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  email!: string | null;

  @ApiPropertyOptional({ nullable: true })
  phone!: string | null;

  @ApiPropertyOptional({ nullable: true })
  address!: string | null;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class CarrierListDto {
  @ApiProperty({ type: [CarrierRecordDto] })
  items!: CarrierRecordDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty()
  total!: number;
}

export class CarrierHistoryItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  carrierId!: string;

  @ApiProperty()
  fieldName!: string;

  @ApiPropertyOptional({ nullable: true })
  previousValue!: string | null;

  @ApiPropertyOptional({ nullable: true })
  newValue!: string | null;

  @ApiProperty()
  actorUserId!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;
}

export class CarrierInactivationPreviewDto {
  @ApiProperty({ description: "Active and inactive vessels that reference this carrier." })
  vesselCount!: number;
}

export class CarrierInactivationDto extends CarrierRecordDto {
  @ApiProperty({ description: "Active and inactive vessels that reference this carrier." })
  vesselCount!: number;
}

export class CarrierHistoryDto {
  @ApiProperty({ type: [CarrierHistoryItemDto] })
  items!: CarrierHistoryItemDto[];
}
