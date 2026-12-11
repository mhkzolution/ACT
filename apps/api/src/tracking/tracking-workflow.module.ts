import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { TrackingApprovalGuard } from "./tracking-approval.guard";
import { TrackingNotificationSettingsGuard } from "./tracking-notification-settings.guard";
import { TrackingViewGuard } from "./tracking-view.guard";
import { TrackingWorkflowController } from "./tracking-workflow.controller";
import { TrackingWorkflowService } from "./tracking-workflow.service";

@Module({
  imports: [AuthModule],
  controllers: [TrackingWorkflowController],
  providers: [
    TrackingWorkflowService,
    TrackingApprovalGuard,
    TrackingNotificationSettingsGuard,
    TrackingViewGuard,
  ],
})
export class TrackingWorkflowModule {}
