import { Controller, Get, HttpStatus, Res } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { HealthResponseDto } from "./health-response.dto";
import { HealthService } from "./health.service";

@ApiTags("health")
@Controller({ path: "health", version: "1" })
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({ operationId: "getHealth" })
  @ApiOkResponse({ type: HealthResponseDto })
  async getHealth(@Res({ passthrough: true }) response: Response) {
    const body = await this.health.check();
    response.status(
      body.status === "ok" ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE,
    );
    return body;
  }
}
