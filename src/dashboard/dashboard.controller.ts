import { Controller, Get, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SESSION_SECURITY_SCHEME } from '../common/swagger.js';
import { RequirePermissions } from '@konnectere/bff-kit';
import { CurrentCtx, type Ctx } from '../common/ctx.js';
import { parseOrBadRequest } from '../common/zod.js';
import { DashboardService, dashboardQuery } from './dashboard.service.js';

@ApiTags('dashboard')
@ApiCookieAuth(SESSION_SECURITY_SCHEME)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermissions('crm:deals.read')
  @ApiOperation({ summary: 'KPIs: pipeline por etapa, monto ponderado, ganados del mes, vencidas' })
  get(@CurrentCtx() ctx: Ctx, @Query() query: unknown) {
    return this.dashboard.get(parseOrBadRequest(dashboardQuery, query).pipelineId, ctx);
  }
}
