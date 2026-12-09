import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class DestinationErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: "Invalid request" })
  message!: string;
}

export class DestinationRecordDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: "DST-000001" })
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ example: "US" })
  country!: string;

  @ApiPropertyOptional({ nullable: true })
  portCode!: string | null;

  @ApiPropertyOptional({ nullable: true })
  portName!: string | null;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class CodeCapacityWarningDto {
  @ApiProperty({
    example: 999,
    description: "Unreserved Destination Code numbers still available. Present only when fewer than 1,000 remain.",
  })
  remaining!: number;
}

export class DestinationListDto {
  @ApiProperty({ type: [DestinationRecordDto] })
  items!: DestinationRecordDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty()
  total!: number;

  @ApiPropertyOptional({ type: CodeCapacityWarningDto })
  codeCapacityWarning?: CodeCapacityWarningDto;
}

export class DestinationCreatedDto extends DestinationRecordDto {
  @ApiPropertyOptional({ type: CodeCapacityWarningDto })
  codeCapacityWarning?: CodeCapacityWarningDto;
}

export class DestinationInactivationDto extends DestinationRecordDto {
  @ApiProperty()
  monthlyPoolCount!: number;
}

export class DestinationInactivationPreviewDto {
  @ApiProperty()
  monthlyPoolCount!: number;
}

export class DestinationHistoryItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  destinationId!: string;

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

export class DestinationHistoryDto {
  @ApiProperty({ type: [DestinationHistoryItemDto] })
  items!: DestinationHistoryItemDto[];
}

export class MonthlyPoolReferenceDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  destinationId!: string;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";

  @ApiProperty()
  destinationCode!: string;

  @ApiProperty()
  destinationName!: string;

  @ApiProperty()
  country!: string;

  @ApiPropertyOptional({ nullable: true })
  portCode!: string | null;

  @ApiPropertyOptional({ nullable: true })
  portName!: string | null;

  @ApiProperty({ enum: ["active", "inactive"] })
  destinationStatus!: "active" | "inactive";
}

export class MonthlyPoolReferenceListDto {
  @ApiProperty({ type: [MonthlyPoolReferenceDto] })
  items!: MonthlyPoolReferenceDto[];
}
