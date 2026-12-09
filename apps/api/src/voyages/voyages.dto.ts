import { ApiProperty } from "@nestjs/swagger";

export class VoyageErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: "Invalid request" })
  message!: string;
}

export class VoyageCarrierDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";
}

export class VoyageVesselDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";

  @ApiProperty({ type: VoyageCarrierDto })
  carrier!: VoyageCarrierDto;
}

export class VoyageRecordDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: "012W" })
  voyageNumber!: string;

  @ApiProperty({ type: VoyageVesselDto })
  vessel!: VoyageVesselDto;

  @ApiProperty({ nullable: true, type: String, format: "date-time" })
  etd!: string | null;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class VoyageListDto {
  @ApiProperty({ type: [VoyageRecordDto] })
  items!: VoyageRecordDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty()
  total!: number;
}

export class VoyageHistoryItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  voyageId!: string;

  @ApiProperty()
  fieldName!: string;

  @ApiProperty({ nullable: true, type: String })
  previousValue!: string | null;

  @ApiProperty({ nullable: true, type: String })
  newValue!: string | null;

  @ApiProperty()
  actorUserId!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;
}

export class VoyageHistoryDto {
  @ApiProperty({ type: [VoyageHistoryItemDto] })
  items!: VoyageHistoryItemDto[];
}
