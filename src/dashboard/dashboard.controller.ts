import { Controller, Get, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@konnectere/bff-kit';
import { parseOrBadRequest } from '../common/zod.js';
import { DashboardService, dashboardQuery } from './dashboard.service.js';

@ApiTags('dashboard')
@ApiCookieAuth('knx_sid')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermissions('crm:deals.read')
  @ApiOperation({ summary: 'KPIs: pipeline por etapa, monto ponderado, ganados del mes, vencidas' })
  get(@Query() query: unknown) {
    return this.dashboard.get(parseOrBadRequest(dashboardQuery, query).pipelineId);
  }
}
