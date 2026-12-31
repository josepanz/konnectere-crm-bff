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
  activityQuery,
  createActivitySchema,
  timelineQuery,
  updateActivitySchema,
} from './activity.dto.js';
import { ActivitiesService } from './activities.service.js';

type Headers_ = Record<string, string | string[] | undefined>;

@ApiTags('activities')
@ApiCookieAuth(SESSION_SECURITY_SCHEME)
@Controller()
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Get('activities')
  @RequirePermissions('crm:activities.read')
  @ApiOperation({ summary: 'Listar actividades (filtros overdue/dueFrom/dueTo/completed, cursor)' })
  list(@CurrentCtx() ctx: Ctx, @Query() query: unknown) {
    return this.activities.list(parseOrBadRequest(activityQuery, query), ctx);
  }

  @Get('activities/:id')
  @RequirePermissions('crm:activities.read')
  get(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string) {
    return this.activities.get(id, ctx);
  }

  @Post('activities')
  @RequirePermissions('crm:activities.write')
  create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    return this.activities.create(ctx, parseOrBadRequest(createActivitySchema, body));
  }

  @Patch('activities/:id')
  @RequirePermissions('crm:activities.write')
  @ApiOperation({
    summary: 'Actualizar o completar (`completed`); If-Match o `version` obligatorio',
  })
  update(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
    @Body() body: unknown,
  ) {
    const input = parseOrBadRequest(updateActivitySchema, body);
    return this.activities.update(ctx, id, expectedVersion(headers, input.version), input);
  }

  @Delete('activities/:id')
  @HttpCode(204)
  @RequirePermissions('crm:activities.write')
  async remove(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
  ): Promise<void> {
    await this.activities.remove(ctx, id, expectedVersion(headers, undefined));
  }

  @Get('companies/:id/timeline')
  @RequirePermissions('crm:companies.read')
  companyTimeline(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
  ) {
    return this.activities.companyTimeline(id, parseOrBadRequest(timelineQuery, query), ctx);
  }

  @Get('contacts/:id/timeline')
  @RequirePermissions('crm:contacts.read')
  contactTimeline(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
  ) {
    return this.activities.contactTimeline(id, parseOrBadRequest(timelineQuery, query), ctx);
  }
}
