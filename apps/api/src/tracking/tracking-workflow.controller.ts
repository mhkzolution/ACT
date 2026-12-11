import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { TrackingEventCreateGuard } from "../tracking-events/tracking-event-create.guard";
import { TrackingApprovalGuard } from "./tracking-approval.guard";
import { TrackingNotificationSettingsGuard } from "./tracking-notification-settings.guard";
import { TrackingViewGuard } from "./tracking-view.guard";
import { TrackingWorkflowService } from "./tracking-workflow.service";
import {
  approveSchema,
  bulkApproveSchema,
  correctedProposalSchema,
  emailSettingSchema,
  rejectSchema,
} from "./tracking-workflow.rules";

const INVALID = { statusCode: 400, message: "Invalid request" };

@ApiTags("tracking")
@ApiBearerAuth()
@Controller({ version: "1" })
export class TrackingWorkflowController {
  constructor(private readonly workflow: TrackingWorkflowService) {}

  @Post("tracking-proposals/bulk-approve")
  @HttpCode(202)
  @UseGuards(AccessTokenGuard, TrackingApprovalGuard)
  @ApiOperation({ operationId: "bulkApproveTrackingProposals" })
  bulkApprove(
    @Req() request: AuthenticatedRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = bulkApproveSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.workflow.bulkApprove(request.auth.user.id, requireIdempotencyKey(idempotencyKey), parsed.data);
  }

  @Get("tracking-proposals/bulk-receipts/:id")
  @UseGuards(AccessTokenGuard, TrackingApprovalGuard)
  @ApiOperation({ operationId: "getTrackingBulkReceipt" })
  bulkReceipt(@Req() request: AuthenticatedRequest, @Param("id") id: string) {
    const receiptId = z.string().uuid().safeParse(id);
    if (!receiptId.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.workflow.bulkReceipt(request.auth.user.id, receiptId.data);
  }

  @Post("tracking-proposals/:id/approve")
  @HttpCode(200)
  @UseGuards(AccessTokenGuard, TrackingApprovalGuard)
  @ApiOperation({ operationId: "approveTrackingProposal" })
  approve(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const proposalId = z.string().uuid().safeParse(id);
    const parsed = approveSchema.safeParse(body);
    if (!proposalId.success || !parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.workflow.approve(
      request.auth.user.id,
      proposalId.data,
      requireIdempotencyKey(idempotencyKey),
      parsed.data,
    );
  }

  @Post("tracking-proposals/:id/reject")
  @HttpCode(200)
  @UseGuards(AccessTokenGuard, TrackingApprovalGuard)
  @ApiOperation({ operationId: "rejectTrackingProposal" })
  reject(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const proposalId = z.string().uuid().safeParse(id);
    const parsed = rejectSchema.safeParse(body);
    if (!proposalId.success || !parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.workflow.reject(
      request.auth.user.id,
      proposalId.data,
      requireIdempotencyKey(idempotencyKey),
      parsed.data,
    );
  }

  @Post("tracking-events/:id/corrected-proposal")
  @HttpCode(200)
  @UseGuards(AccessTokenGuard, TrackingApprovalGuard)
  @ApiOperation({ operationId: "correctTrackingProposal" })
  correct(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const eventId = z.string().uuid().safeParse(id);
    const parsed = correctedProposalSchema.safeParse(body ?? {});
    if (!eventId.success || !parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.workflow.correct(
      request.auth.user.id,
      eventId.data,
      requireIdempotencyKey(idempotencyKey),
      parsed.data,
    );
  }

  @Post("tracking-events/:id/reprocess")
  @HttpCode(200)
  @UseGuards(AccessTokenGuard, TrackingEventCreateGuard)
  @ApiOperation({ operationId: "reprocessTrackingEvent" })
  reprocess(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ) {
    const eventId = z.string().uuid().safeParse(id);
    if (!eventId.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.workflow.reprocess(request.auth.user.id, eventId.data, requireIdempotencyKey(idempotencyKey));
  }

  @Get("tracking-notifications")
  @UseGuards(AccessTokenGuard, TrackingViewGuard)
  @ApiOperation({ operationId: "listTrackingNotifications" })
  notifications(
    @Req() request: AuthenticatedRequest,
    @Query("page") page: string | undefined,
    @Query("limit") limit: string | undefined,
  ) {
    if (!request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.workflow.notifications(request.auth.user.id, pageNumber(page, 1), pageNumber(limit, 20));
  }

  @Patch("tracking-notifications/:id/read")
  @UseGuards(AccessTokenGuard, TrackingViewGuard)
  @ApiOperation({ operationId: "markTrackingNotificationRead" })
  markRead(@Req() request: AuthenticatedRequest, @Param("id") id: string) {
    const notificationId = z.string().uuid().safeParse(id);
    if (!notificationId.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.workflow.markRead(request.auth.user.id, notificationId.data);
  }

  @Get("tracking-email-settings")
  @UseGuards(AccessTokenGuard, TrackingNotificationSettingsGuard)
  @ApiOperation({ operationId: "getTrackingEmailSettings" })
  emailSettings() {
    return this.workflow.emailSettings();
  }

  @Patch("tracking-email-settings")
  @UseGuards(AccessTokenGuard, TrackingNotificationSettingsGuard)
  @ApiOperation({ operationId: "updateTrackingEmailSetting" })
  updateEmailSetting(
    @Req() request: AuthenticatedRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = emailSettingSchema.safeParse(body);
    if (!parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.workflow.updateEmailSetting(
      request.auth.user.id,
      requireIdempotencyKey(idempotencyKey),
      parsed.data,
    );
  }
}

function requireIdempotencyKey(value: string | undefined): string {
  const key = value?.trim() ?? "";
  if (key.length < 1 || key.length > 255) {
    throw new BadRequestException(INVALID);
  }
  return key;
}

function pageNumber(value: string | undefined, fallback: number): number {
  if (value === undefined || value === "") {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new BadRequestException(INVALID);
  }
  return parsed;
}
