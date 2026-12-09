import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MonthlyPoolUpdateGuard } from "../spare-space/monthly-pool.guards";
import { SpaceAllocationLookup } from "./space-allocation-lookup";
import { VoyageReplacementService } from "./voyage-replacement.command";
import { VoyageHistoryGuard, VoyageUpdateGuard, VoyageViewGuard } from "./voyage.guards";
import { VoyagesController } from "./voyages.controller";
import { VoyagesService } from "./voyages.service";

@Module({
  imports: [AuthModule],
  controllers: [VoyagesController],
  providers: [
    VoyagesService,
    VoyageReplacementService,
    MonthlyPoolUpdateGuard,
    SpaceAllocationLookup,
    VoyageViewGuard,
    VoyageUpdateGuard,
    VoyageHistoryGuard,
  ],
})
export class VoyagesModule {}
