import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "zod";
import { AccessTokenGuard, type AuthenticatedRequest } from "../auth/access-token.guard";
import { MonthlyPoolViewGuard, MonthlyPoolUpdateGuard } from "./monthly-pool.guards";
import { parseMonth } from "./monthly-pool.rules";
import {
  MonthlyPoolErrorDto,
  MonthlyPoolHistoryDto,
  MonthlyPoolListDto,
  MonthlyPoolRecordDto,
} from "./monthly-pools.dto";
import { MonthlyPoolsService } from "./monthly-pools.service";

const INVALID = { statusCode: 400, message: "Invalid request" };

const quantitySchema = z.object({
  containerType: z.enum(["20GP", "40DC", "40HC"]),
  agreedQuantity: z.number().int().min(0),
});

const quantitiesSchema = z.array(quantitySchema).max(3).superRefine((rows, context) => {
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.containerType)) {
      context.addIssue({ code: "custom", message: "duplicate container type" });
    }
    seen.add(row.containerType);
  }
});

const createSchema = z.object({
  carrierId: z.string().uuid(),
  destinationId: z.string().uuid(),
  month: z.string(),
  quantities: quantitiesSchema,
});

const changeSchema = z.object({
  version: z.number().int().min(1),
  reason: z.string().trim().min(1).max(1000),
  quantities: quantitiesSchema.min(1),
});

const listSchema = z.object({
  page: z.coerce.number().int().min(1),
  limit: z.coerce.number().int().min(1).max(100),
});

@ApiTags("monthly-pools")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller({ version: "1" })
export class MonthlyPoolsController {
  constructor(private readonly pools: MonthlyPoolsService) {}

  @Get("monthly-pools")
  @UseGuards(MonthlyPoolViewGuard)
  @ApiOperation({ operationId: "listMonthlyPools" })
  @ApiOkResponse({ type: MonthlyPoolListDto })
  @ApiUnauthorizedResponse({ type: MonthlyPoolErrorDto })
  @ApiForbiddenResponse({ type: MonthlyPoolErrorDto })
  list(@Query() query: Record<string, string | string[] | undefined>): Promise<MonthlyPoolListDto> {
    const parsed = listSchema.safeParse({
      page: blank(query.page) ? 1 : query.page,
      limit: blank(query.limit) ? 20 : query.limit,
    });
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.pools.list(parsed.data);
  }

  @Post("monthly-pools")
  @HttpCode(200)
  @UseGuards(MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "createMonthlyPool" })
  @ApiOkResponse({ type: MonthlyPoolRecordDto })
  @ApiUnauthorizedResponse({ type: MonthlyPoolErrorDto })
  @ApiForbiddenResponse({ type: MonthlyPoolErrorDto })
  @ApiNotFoundResponse({ type: MonthlyPoolErrorDto })
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown): Promise<MonthlyPoolRecordDto> {
    const parsed = createSchema.safeParse(body);
    const month = parsed.success ? parseMonth(parsed.data.month) : null;
    if (!parsed.success || !month || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.pools.create(
      {
        carrierId: parsed.data.carrierId,
        destinationId: parsed.data.destinationId,
        monthStart: month,
        quantities: parsed.data.quantities,
      },
      request.auth.user.id,
    );
  }

  @Get("monthly-pools/:id/history")
  @UseGuards(MonthlyPoolViewGuard)
  @ApiOperation({ operationId: "getMonthlyPoolHistory" })
  @ApiOkResponse({ type: MonthlyPoolHistoryDto })
  @ApiUnauthorizedResponse({ type: MonthlyPoolErrorDto })
  @ApiForbiddenResponse({ type: MonthlyPoolErrorDto })
  @ApiNotFoundResponse({ type: MonthlyPoolErrorDto })
  history(@Param("id") id: string): Promise<MonthlyPoolHistoryDto> {
    const parsed = z.string().uuid().safeParse(id);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.pools.history(parsed.data);
  }

  @Get("monthly-pools/:id")
  @UseGuards(MonthlyPoolViewGuard)
  @ApiOperation({ operationId: "getMonthlyPool" })
  @ApiOkResponse({ type: MonthlyPoolRecordDto })
  @ApiUnauthorizedResponse({ type: MonthlyPoolErrorDto })
  @ApiForbiddenResponse({ type: MonthlyPoolErrorDto })
  @ApiNotFoundResponse({ type: MonthlyPoolErrorDto })
  get(@Param("id") id: string): Promise<MonthlyPoolRecordDto> {
    const parsed = z.string().uuid().safeParse(id);
    if (!parsed.success) {
      throw new BadRequestException(INVALID);
    }
    return this.pools.get(parsed.data);
  }

  @Post("monthly-pools/:id/agreed-quantity")
  @HttpCode(200)
  @UseGuards(MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "changeMonthlyPoolAgreedQuantity" })
  @ApiOkResponse({ type: MonthlyPoolRecordDto })
  @ApiUnauthorizedResponse({ type: MonthlyPoolErrorDto })
  @ApiForbiddenResponse({ type: MonthlyPoolErrorDto })
  @ApiNotFoundResponse({ type: MonthlyPoolErrorDto })
  @ApiConflictResponse({ type: MonthlyPoolErrorDto })
  changeAgreed(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<MonthlyPoolRecordDto> {
    const poolId = z.string().uuid().safeParse(id);
    const parsed = changeSchema.safeParse(body);
    if (!poolId.success || !parsed.success || !request.auth) {
      throw new BadRequestException(INVALID);
    }
    return this.pools.changeAgreed(poolId.data, parsed.data, request.auth.user.id);
  }

  @Delete("monthly-pools/:id")
  @HttpCode(200)
  @UseGuards(MonthlyPoolUpdateGuard)
  @ApiOperation({ operationId: "deleteMonthlyPool" })
  @ApiOkResponse({ schema: { example: { deleted: true } } })
  remove(@Param("id") id: string): Promise<{ deleted: true }> {
    const poolId = z.string().uuid().safeParse(id);
    if (!poolId.success) {
      throw new BadRequestException(INVALID);
    }
    return this.pools.remove(poolId.data).then(() => ({ deleted: true as const }));
  }
}

function blank(value: string | string[] | undefined): boolean {
  return value === undefined || value === "" || Array.isArray(value);
}
