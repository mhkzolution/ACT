import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class SpareBookingErrorDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({ example: "Invalid request" })
  message!: string;
}

export class SpareBookingAllocationDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  voyageId!: string;

  @ApiProperty()
  voyageNumber!: string;

  @ApiPropertyOptional({ nullable: true })
  etd?: string | null;

  @ApiPropertyOptional({ nullable: true })
  actualBookingId?: string | null;

  @ApiProperty({ example: "20GP" })
  containerType!: string;

  @ApiProperty({ example: 1 })
  quantity!: number;

  @ApiProperty({ example: "reserved" })
  status!: string;
}

export class SpareBookingRecordDto {
  @ApiProperty()
  id!: string;

  @ApiPropertyOptional({ nullable: true })
  monthlyPoolId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  destinationId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  destinationCode!: string | null;

  @ApiPropertyOptional({ nullable: true })
  destinationName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  cancelledAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  cancelReason!: string | null;

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiProperty()
  createdByUserId!: string;

  @ApiProperty({ type: [SpareBookingAllocationDto] })
  allocations!: SpareBookingAllocationDto[];
}

export class ConfirmQuantityDto {
  @ApiProperty({ example: "20GP" })
  containerType!: string;

  @ApiProperty()
  agreedQuantity!: number;

  @ApiProperty()
  reservedQuantity!: number;

  @ApiProperty()
  confirmedQuantity!: number;

  @ApiProperty()
  availableQuantity!: number;
}

export class ConfirmResultDto {
  @ApiProperty()
  spareBookingId!: string;

  @ApiProperty()
  monthlyPoolId!: string;

  @ApiProperty({ type: [SpareBookingAllocationDto] })
  allocations!: SpareBookingAllocationDto[];

  @ApiProperty({ type: [ConfirmQuantityDto] })
  quantities!: ConfirmQuantityDto[];
}

export class ReleaseResultDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  spareBookingId!: string;

  @ApiProperty()
  monthlyPoolId!: string;

  @ApiProperty()
  voyageId!: string;

  @ApiProperty()
  voyageNumber!: string;

  @ApiProperty({ example: "20GP" })
  containerType!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty({ example: "released" })
  status!: string;

  @ApiProperty()
  releasedAt!: string;

  @ApiProperty({ type: [ConfirmQuantityDto] })
  quantities!: ConfirmQuantityDto[];
}

export class CancelResultDto {
  @ApiProperty()
  spareBookingId!: string;

  @ApiPropertyOptional({ nullable: true })
  monthlyPoolId!: string | null;

  @ApiProperty()
  cancelledAt!: string;

  @ApiProperty()
  cancelReason!: string;

  @ApiProperty({ type: [SpareBookingAllocationDto] })
  allocations!: SpareBookingAllocationDto[];

  @ApiProperty({ type: [ConfirmQuantityDto] })
  quantities!: ConfirmQuantityDto[];
}

export class ReserveResultDto {
  @ApiProperty()
  spareBookingId!: string;

  @ApiProperty()
  monthlyPoolId!: string;

  @ApiProperty()
  destinationId!: string;

  @ApiProperty({ type: [SpareBookingAllocationDto] })
  allocations!: SpareBookingAllocationDto[];
}

export class SpareBookingListDto {
  @ApiProperty({ type: [SpareBookingRecordDto] })
  items!: SpareBookingRecordDto[];

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;
}
