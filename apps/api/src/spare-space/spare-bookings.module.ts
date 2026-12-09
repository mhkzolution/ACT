import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ActualBookingService } from "./actual-booking.command";
import { ActualBookingsController } from "./actual-bookings.controller";
import { MonthlyPoolUpdateGuard, MonthlyPoolViewGuard, BookingUpdateGuard } from "./monthly-pool.guards";
import { CancelService } from "./cancel.command";
import { ConfirmService } from "./confirm.command";
import { ReleaseService } from "./release.command";
import { ReserveService } from "./reserve.command";
import { SpareBookingsController } from "./spare-bookings.controller";
import { SpareBookingsService } from "./spare-bookings.service";

@Module({
  imports: [AuthModule],
  controllers: [SpareBookingsController, ActualBookingsController],
  providers: [SpareBookingsService, ReserveService, ConfirmService, ReleaseService, CancelService, ActualBookingService, MonthlyPoolViewGuard, MonthlyPoolUpdateGuard, BookingUpdateGuard],
})
export class SpareBookingsModule {}
