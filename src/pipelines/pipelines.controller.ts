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
  Put,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SESSION_SECURITY_SCHEME } from '../common/swagger.js';
import { RequirePermissions } from '@konnectere/bff-kit';
import { CurrentCtx, type Ctx } from '../common/ctx.js';
import { expectedVersion } from '../common/optimistic.js';
import { z } from 'zod';
import { parseOrBadRequest } from '../common/zod.js';
import {
  createPipelineSchema,
  createStageSchema,
  reorderSchema,
  updatePipelineSchema,
  updateStageSchema,
} from './pipeline.dto.js';
import { PipelinesService } from './pipelines.service.js';

const stageParams = z.object({ id: z.uuid(), stageId: z.uuid() });

type Headers_ = Record<string, string | string[] | undefined>;

@ApiTags('pipelines')
@ApiCookieAuth(SESSION_SECURITY_SCHEME)
@Controller('pipelines')
export class PipelinesController {
  constructor(private readonly pipelines: PipelinesService) {}

  @Get()
  @RequirePermissions('crm:deals.read', 'crm:pipelines.write')
  @ApiOperation({ summary: 'Pipelines con sus etapas ordenadas' })
  list() {
    return this.pipelines.list();
  }

  @Get(':id')
  @RequirePermissions('crm:deals.read', 'crm:pipelines.write')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.pipelines.get(id);
  }

  @Post()
  @RequirePermissions('crm:pipelines.write')
  create(@CurrentCtx() ctx: Ctx, @Body() body: unknown) {
    return this.pipelines.create(ctx, parseOrBadRequest(createPipelineSchema, body));
  }

  @Patch(':id')
  @RequirePermissions('crm:pipelines.write')
  update(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers() headers: Headers_,
    @Body() body: unknown,
  ) {
    const input = parseOrBadRequest(updatePipelineSchema, body);
    return this.pipelines.update(ctx, id, expectedVersion(headers, input.version), input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('crm:pipelines.write')
  async remove(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.pipelines.remove(ctx, id);
  }

  @Post(':id/stages')
  @RequirePermissions('crm:pipelines.write')
  addStage(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.pipelines.addStage(ctx, id, parseOrBadRequest(createStageSchema, body));
  }

  @Put(':id/stages/order')
  @RequirePermissions('crm:pipelines.write')
  @ApiOperation({ summary: 'Reordenar etapas (permutación completa de los ids)' })
  reorder(@CurrentCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.pipelines.reorder(ctx, id, parseOrBadRequest(reorderSchema, body).stageIds);
  }

  @Patch(':id/stages/:stageId')
  @RequirePermissions('crm:pipelines.write')
  updateStage(
    @CurrentCtx() ctx: Ctx,
    @Param() params: unknown,
    @Headers() headers: Headers_,
    @Body() body: unknown,
  ) {
    const ids = parseOrBadRequest(stageParams, params);
    const input = parseOrBadRequest(updateStageSchema, body);
    return this.pipelines.updateStage(
      ctx,
      { pipelineId: ids.id, stageId: ids.stageId },
      expectedVersion(headers, input.version),
      input,
    );
  }

  @Delete(':id/stages/:stageId')
  @RequirePermissions('crm:pipelines.write')
  removeStage(
    @CurrentCtx() ctx: Ctx,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('stageId', ParseUUIDPipe) stageId: string,
  ) {
    return this.pipelines.removeStage(ctx, id, stageId);
  }
}
