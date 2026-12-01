import { Injectable } from "@nestjs/common";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { PrismaService } from "../prisma/prisma.service";

export type HealthBody = {
  status: "ok" | "error";
  database: "up" | "down";
  timestamp: string;
};

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectPinoLogger(HealthService.name)
    private readonly logger: PinoLogger,
  ) {}

  async check(): Promise<HealthBody> {
    const timestamp = new Date().toISOString();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: "ok", database: "up", timestamp };
    } catch (error) {
      this.logger.error({ err: error }, "database health check failed");
      return { status: "error", database: "down", timestamp };
    }
  }
}
