import { Module } from "@nestjs/common";
import { LoggerModule } from "nestjs-pino";
import { AbuseRedisModule } from "./auth/abuse-redis.module";
import { AuthModule } from "./auth/auth.module";
import { HealthModule } from "./health/health.module";
import { PermissionsModule } from "./permissions/permissions.module";
import { PrismaModule } from "./prisma/prisma.module";
import { CarriersModule } from "./carriers/carriers.module";
import { VesselsModule } from "./vessels/vessels.module";
import { VoyagesModule } from "./voyages/voyages.module";
import { MonthlyPoolsModule } from "./spare-space/monthly-pools.module";
import { SpareBookingsModule } from "./spare-space/spare-bookings.module";
import { DestinationsModule } from "./destinations/destinations.module";
import { CutoffsModule } from "./cut-offs/cut-offs.module";
import { FreightBookingsModule } from "./freight-bookings/freight-bookings.module";
import { TrackingEventsModule } from "./tracking-events/tracking-events.module";
import { TrackingReadModule } from "./tracking/tracking-read.module";
import { TrackingWorkflowModule } from "./tracking/tracking-workflow.module";
import { PartiesModule } from "./parties/parties.module";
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
    DestinationsModule,
    PartiesModule,
    FreightBookingsModule,
    TrackingEventsModule,
    TrackingReadModule,
    TrackingWorkflowModule,
    CutoffsModule,
    CarriersModule,
    VesselsModule,
    VoyagesModule,
    MonthlyPoolsModule,
    SpareBookingsModule,
    PermissionsModule,
  ],
})
export class AppModule {}
