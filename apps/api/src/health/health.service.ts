import { Injectable } from "@nestjs/common";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { PrismaService } from "../prisma/prisma.service";

export type HealthBody = {
  status: "ok" | "error";
  database: "up" | "down";
  timestamp: string;
};

const SAFE_ERROR_CODE = /^[A-Za-z][A-Za-z0-9_]*$/;

function logSafeError(error: unknown): { name: string; code?: string } {
  const name = error instanceof Error ? error.name : "Error";
  if (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string" &&
    SAFE_ERROR_CODE.test(error.code)
  ) {
    return { name, code: error.code };
  }
  return { name };
}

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
      this.logger.error(
        { err: logSafeError(error) },
        "database health check failed",
      );
      return { status: "error", database: "down", timestamp };
    }
  }
}
