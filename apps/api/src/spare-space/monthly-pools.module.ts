import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MonthlyPoolUpdateGuard, MonthlyPoolViewGuard } from "./monthly-pool.guards";
import { MonthlyPoolsController } from "./monthly-pools.controller";
import { MonthlyPoolsService } from "./monthly-pools.service";

@Module({
  imports: [AuthModule],
  controllers: [MonthlyPoolsController],
  providers: [MonthlyPoolsService, MonthlyPoolViewGuard, MonthlyPoolUpdateGuard],
})
export class MonthlyPoolsModule {}
