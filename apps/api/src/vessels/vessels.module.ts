import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { VesselHistoryGuard, VesselUpdateGuard, VesselViewGuard } from "./vessel.guards";
import { VesselsController } from "./vessels.controller";
import { VesselsService } from "./vessels.service";

@Module({
  imports: [AuthModule],
  controllers: [VesselsController],
  providers: [VesselsService, VesselViewGuard, VesselUpdateGuard, VesselHistoryGuard],
})
export class VesselsModule {}
