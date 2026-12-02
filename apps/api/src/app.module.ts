import { Module } from "@nestjs/common";
import { LoggerModule } from "nestjs-pino";
import { AbuseRedisModule } from "./auth/abuse-redis.module";
import { AuthModule } from "./auth/auth.module";
import { HealthModule } from "./health/health.module";
import { PermissionsModule } from "./permissions/permissions.module";
import { PrismaModule } from "./prisma/prisma.module";
import { UsersModule } from "./users/users.module";

export const redactPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  "*.password",
  "*.token",
  "*.refreshToken",
  "*.accessToken",
  "*.secret",
  "*.*.secret",
  "*.*.*.secret",
  "passwordHash",
  "*.passwordHash",
  "*.*.passwordHash",
  "*.*.*.passwordHash",
  "ABUSE_HMAC_SECRET_V1",
  "ABUSE_HMAC_SECRET_V2",
  "*.ABUSE_HMAC_SECRET_V1",
  "*.ABUSE_HMAC_SECRET_V2",
  "*.*.ABUSE_HMAC_SECRET_V1",
  "*.*.ABUSE_HMAC_SECRET_V2",
  "*.*.*.ABUSE_HMAC_SECRET_V1",
  "*.*.*.ABUSE_HMAC_SECRET_V2",
  "REDIS_PASSWORD",
  "*.REDIS_PASSWORD",
  "*.*.REDIS_PASSWORD",
  "*.*.*.REDIS_PASSWORD",
  "REDIS_URL",
  "*.REDIS_URL",
  "*.*.REDIS_URL",
  "*.*.*.REDIS_URL",
  "hmacSecret",
  "*.hmacSecret",
  "*.*.hmacSecret",
  "*.*.*.hmacSecret",
  "redisPassword",
  "*.redisPassword",
  "*.*.redisPassword",
  "*.*.*.redisPassword",
  "redisUrl",
  "*.redisUrl",
  "*.*.redisUrl",
  "*.*.*.redisUrl",
];

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        redact: {
          paths: redactPaths,
          censor: "[Redacted]",
        },
      },
    }),
    PrismaModule,
    HealthModule,
    AbuseRedisModule,
    AuthModule,
    UsersModule,
    PermissionsModule,
  ],
})
export class AppModule {}
