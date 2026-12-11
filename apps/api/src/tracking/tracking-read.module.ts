import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { TrackingCorrectionController } from "./tracking-correction.controller";
import { TrackingCorrectionService } from "./tracking-correction.service";
import { TrackingCurrentUpdateGuard } from "./tracking-current-update.guard";
import { TrackingReadController } from "./tracking-read.controller";
import { TrackingReadService } from "./tracking-read.service";
import { TrackingViewGuard } from "./tracking-view.guard";

@Module({
  imports: [AuthModule],
  controllers: [TrackingReadController, TrackingCorrectionController],
  providers: [TrackingReadService, TrackingCorrectionService, TrackingViewGuard, TrackingCurrentUpdateGuard],
})
export class TrackingReadModule {}
