import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class PartyErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty()
  message!: string;
}

export class PartyRecordDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: "CUS-000001" })
  code!: string;

  @ApiProperty()
  companyName!: string;

  @ApiPropertyOptional({ nullable: true })
  taxId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  afdsCustomerCode!: string | null;

  @ApiProperty()
  address!: string;

  @ApiProperty()
  subDistrict!: string;

  @ApiProperty()
  district!: string;

  @ApiProperty()
  province!: string;

  @ApiProperty()
  postalCode!: string;

  @ApiProperty({ example: "TH" })
  country!: string;

  @ApiPropertyOptional({ nullable: true })
  phone!: string | null;

  @ApiPropertyOptional({ nullable: true })
  email!: string | null;

  @ApiProperty({ enum: ["active", "inactive"] })
  status!: "active" | "inactive";

  @ApiProperty()
  version!: number;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiPropertyOptional({ type: [String] })
  duplicateWarnings?: string[];
}

export class PartyListDto {
  @ApiProperty({ type: [PartyRecordDto] })
  items!: PartyRecordDto[];

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;
}

export class PartyInactivationPreviewDto {
  @ApiProperty({ description: "False while reference categories remain undecided. No counts are invented." })
  categoriesDecided!: false;

  @ApiProperty({ type: [String] })
  categories!: [];
}

export class PartyHistoryDto {
  @ApiProperty({ type: [Object] })
  items!: Array<{
    id: string;
    fieldName: string;
    previousValue: string | null;
    newValue: string | null;
    actorUserId: string;
    reason: string;
    createdAt: string;
  }>;
}
