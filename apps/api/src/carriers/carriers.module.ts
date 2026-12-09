import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CarrierHistoryGuard, CarrierUpdateGuard, CarrierViewGuard } from "./carrier.guards";
import { CarriersController } from "./carriers.controller";
import { CarriersService } from "./carriers.service";

@Module({
  imports: [AuthModule],
  controllers: [CarriersController],
  providers: [CarriersService, CarrierViewGuard, CarrierUpdateGuard, CarrierHistoryGuard],
})
export class CarriersModule {}
