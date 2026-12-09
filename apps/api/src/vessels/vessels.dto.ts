import { ApiProperty } from "@nestjs/swagger";

export class VesselErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: "Invalid request" })
  message!: string;
}

export class VesselCarrierDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: "AB-001" })
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";
}

export class VesselRecordDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: "AB-001" })
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: VesselCarrierDto })
  carrier!: VesselCarrierDto;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class VesselListDto {
  @ApiProperty({ type: [VesselRecordDto] })
  items!: VesselRecordDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty()
  total!: number;
}

export class VesselHistoryItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  vesselId!: string;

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

export class VesselInactivationPreviewDto {
  @ApiProperty({ description: "Active and inactive voyages that reference this vessel." })
  voyageCount!: number;
}

export class VesselInactivationDto extends VesselRecordDto {
  @ApiProperty({ description: "Active and inactive voyages that reference this vessel." })
  voyageCount!: number;
}

export class VesselHistoryDto {
  @ApiProperty({ type: [VesselHistoryItemDto] })
  items!: VesselHistoryItemDto[];
}
