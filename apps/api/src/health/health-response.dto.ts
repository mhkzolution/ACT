import { ApiProperty } from "@nestjs/swagger";

export class HealthResponseDto {
  @ApiProperty({ enum: ["ok", "error"] })
  status!: "ok" | "error";

  @ApiProperty({ enum: ["up", "down"] })
  database!: "up" | "down";

  @ApiProperty({ example: "2026-12-01T02:30:00.000Z" })
  timestamp!: string;
}
