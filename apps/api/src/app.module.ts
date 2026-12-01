import { Module } from "@nestjs/common";
import { LoggerModule } from "nestjs-pino";
import { HealthModule } from "./health/health.module";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        redact: {
          paths: [
            "req.headers.authorization",
            "req.headers.cookie",
            "*.password",
            "*.token",
            "*.refreshToken",
            "*.accessToken",
            "*.secret",
          ],
          censor: "[Redacted]",
        },
      },
    }),
    PrismaModule,
    HealthModule,
  ],
})
export class AppModule {}
