import { Global, Module } from "@nestjs/common";
import { AbuseRedisService } from "./abuse-redis.service";

@Global()
@Module({
  providers: [AbuseRedisService],
  exports: [AbuseRedisService],
})
export class AbuseRedisModule {}
