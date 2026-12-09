import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class MonthlyPoolErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: "Invalid request" })
  message!: string;
}

export class MonthlyPoolQuantityDto {
  @ApiProperty({ enum: ["20GP", "40DC", "40HC"] })
  containerType!: "20GP" | "40DC" | "40HC";

  @ApiProperty({ example: 40 })
  agreedQuantity!: number;

  @ApiProperty({ example: 0 })
  reservedQuantity!: number;

  @ApiProperty({ example: 0 })
  confirmedQuantity!: number;

  @ApiProperty({ example: 40 })
  availableQuantity!: number;
}

export class MonthlyPoolRecordDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  carrierId!: string;

  @ApiProperty()
  carrierCode!: string;

  @ApiProperty()
  carrierName!: string;

  @ApiProperty()
  destinationId!: string;

  @ApiProperty()
  destinationCode!: string;

  @ApiProperty()
  destinationName!: string;

  @ApiProperty({ example: "2026-12" })
  month!: string;

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty({ type: [MonthlyPoolQuantityDto] })
  quantities!: MonthlyPoolQuantityDto[];

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class MonthlyPoolListDto {
  @ApiProperty({ type: [MonthlyPoolRecordDto] })
  items!: MonthlyPoolRecordDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 0 })
  total!: number;
}

export class MonthlyPoolHistoryItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: ["20GP", "40DC", "40HC"] })
  containerType!: "20GP" | "40DC" | "40HC";

  @ApiPropertyOptional({ nullable: true, example: null })
  previousAgreed!: number | null;

  @ApiProperty({ example: 40 })
  newAgreed!: number;

  @ApiProperty()
  actorUserId!: string;

  @ApiPropertyOptional({ nullable: true })
  reason!: string | null;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;
}

export class MonthlyPoolHistoryDto {
  @ApiProperty({ type: [MonthlyPoolHistoryItemDto] })
  items!: MonthlyPoolHistoryItemDto[];
}
