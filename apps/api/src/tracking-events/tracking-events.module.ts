import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { TrackingEventCreateGuard } from "./tracking-event-create.guard";
import { TrackingEventsController } from "./tracking-events.controller";
import { TrackingEventsService } from "./tracking-events.service";

@Module({
  imports: [AuthModule],
  controllers: [TrackingEventsController],
  providers: [TrackingEventsService, TrackingEventCreateGuard],
})
export class TrackingEventsModule {}