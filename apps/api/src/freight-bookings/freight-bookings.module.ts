import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DocTaskManageGuard, FreightBookingUpdateGuard, FreightBookingViewGuard } from "./freight-booking.guards";
import { FreightBookingsController } from "./freight-bookings.controller";
import { FreightBookingsService } from "./freight-bookings.service";

@Module({
  imports: [AuthModule],
  controllers: [FreightBookingsController],
  providers: [FreightBookingsService, FreightBookingViewGuard, FreightBookingUpdateGuard, DocTaskManageGuard],
})
export class FreightBookingsModule {}
