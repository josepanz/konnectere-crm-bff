import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SESSION_SECURITY_SCHEME } from '../common/swagger.js';
import { RequirePermissions } from '@konnectere/bff-kit';
import { CurrentCtx, type Ctx } from '../common/ctx.js';
import { expectedVersion } from '../common/optimistic.js';
import { parseOrBadRequest } from '../common/zod.js';
import {
  boardQuery,
  createDealSchema,
  dealQuery,
  moveStageSchema,
  updateDealSchema,
} from './deal.dto.js';
import { DealsService } from './deals.service.js';

type Headers_ = Record<string, string | string[] | undefined>;

@ApiTags('deals')
@ApiCookieAuth(SESSION_SECURITY_SCHEME)
@Controller('deals')
export class DealsController {
  constructor(private readonly deals: DealsService) {}

  @Get()
  @RequirePermissions('crm:deals.read')
  @ApiOperation({ summary: 'Listar deals (cursor, búsqueda q, filtros y sort)' })
  list(@CurrentCtx() ctx: Ctx, @Query() query: unknown) {
    return this.deals.list(parseOrBadRequest(dealQuery, query), ctx);
  }

  @Get('board')
  @RequirePermissions('crm:deals.read')
  @ApiOperation({ summary: 'Tablero kanban: columnas por etapa con sus deals' })
  board(@CurrentCtx() ctx: Ctx, @Query() query: unknown) {
    return this.deals.board(parseOrBadRequest(boardQuery, query), ctx);
  }

  @Get(':id')
  @RequirePermissions('crm:deals.read')
  get(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    return this.deals.get(id, ctx);
  }

  @Post()
  @RequirePermissions('crm:deals.write')
  create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    return this.deals.create(ctx, parseOrBadRequest(createDealSchema, body));
  }

  @Patch(':id')
  @RequirePermissions('crm:deals.write')
  update(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
    @Body() body: unknown,
  ) {
    const input = parseOrBadRequest(updateDealSchema, body);
    return this.deals.update(ctx, id, expectedVersion(headers, input.version), input);
  }

  @Patch(':id/stage')
  @RequirePermissions('crm:deals.write')
  @ApiOperation({ summary: 'Mover de etapa (kanban); registra una actividad automática' })
  moveStage(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
    @Body() body: unknown,
  ) {
    const input = parseOrBadRequest(moveStageSchema, body);
    return this.deals.moveStage(ctx, id, expectedVersion(headers, input.version), input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('crm:deals.write')
  async remove(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
  ): Promise<void> {
    await this.deals.remove(ctx, id, expectedVersion(headers, undefined));
  }
}
