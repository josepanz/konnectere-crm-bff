import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Ctx } from '../common/ctx.js';
import { conflictOrNotFound } from '../common/errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  DEFAULT_STAGES,
  type CreatePipeline,
  type CreateStage,
  type UpdatePipeline,
  type UpdateStage,
} from './pipeline.dto.js';

const include = {
  stages: { orderBy: { position: 'asc' } },
} satisfies Prisma.PipelineInclude;
export type PipelineView = Prisma.PipelineGetPayload<{ include: typeof include }>;

@Injectable()
export class PipelinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
  ) {}

  list(): Promise<PipelineView[]> {
    return this.prisma.pipeline.findMany({
      where: { deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include,
    });
  }

  async get(id: string): Promise<PipelineView> {
    const pipeline = await this.prisma.pipeline.findFirst({
      where: { id, deletedAt: null },
      include,
    });
    if (!pipeline) throw new NotFoundException('Pipeline no encontrado');
    return pipeline;
  }

  async create(ctx: Ctx, input: CreatePipeline): Promise<PipelineView> {
    const stages = input.stages ?? DEFAULT_STAGES;
    const pipeline = await this.prisma.$transaction(async (tx) => {
      const isFirst = (await tx.pipeline.count({ where: { deletedAt: null } })) === 0;
      const isDefault = input.isDefault ?? isFirst;
      if (isDefault)
        await tx.pipeline.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      return tx.pipeline.create({
        data: {
          name: input.name,
          isDefault,
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
          stages: {
            create: stages.map((stage, position) => ({
              ...stage,
              position,
              createdBy: ctx.userId,
              updatedBy: ctx.userId,
            })),
          },
        },
        include,
      });
    });
    await this.integrations.audit(ctx, 'crm.pipeline.create', {
      type: 'pipeline',
      id: pipeline.id,
    });
    return pipeline;
  }

  async update(
    ctx: Ctx,
    id: string,
    expected: number,
    input: UpdatePipeline,
  ): Promise<PipelineView> {
    const pipeline = await this.prisma.$transaction(async (tx) => {
      if (input.isDefault) {
        await tx.pipeline.updateMany({
          where: { isDefault: true, id: { not: id } },
          data: { isDefault: false },
        });
      }
      const result = await tx.pipeline.updateMany({
        where: { id, version: expected, deletedAt: null },
        data: {
          ...(input.name ? { name: input.name } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
          updatedBy: ctx.userId,
          version: { increment: 1 },
        },
      });
      if (result.count === 0) {
        throw conflictOrNotFound(
          'registro',
          await tx.pipeline.findFirst({
            where: { id, deletedAt: null },
            select: { version: true },
          }),
        );
      }
      return tx.pipeline.findUniqueOrThrow({ where: { id }, include });
    });
    await this.integrations.audit(ctx, 'crm.pipeline.update', { type: 'pipeline', id });
    return pipeline;
  }

  async remove(ctx: Ctx, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const pipeline = await tx.pipeline.findFirst({ where: { id, deletedAt: null } });
      if (!pipeline) throw new NotFoundException('Pipeline no encontrado');
      if (await tx.deal.count({ where: { pipelineId: id, deletedAt: null } })) {
        throw new ConflictException('El pipeline tiene deals; muévalos antes de eliminarlo');
      }
      await tx.pipeline.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          isDefault: false,
          updatedBy: ctx.userId,
          version: { increment: 1 },
        },
      });
    });
    await this.integrations.audit(ctx, 'crm.pipeline.delete', { type: 'pipeline', id });
  }

  async addStage(ctx: Ctx, pipelineId: string, input: CreateStage): Promise<PipelineView> {
    await this.prisma.$transaction(async (tx) => {
      const pipeline = await tx.pipeline.findFirst({ where: { id: pipelineId, deletedAt: null } });
      if (!pipeline) throw new NotFoundException('Pipeline no encontrado');
      const last = await tx.stage.findFirst({
        where: { pipelineId },
        orderBy: { position: 'desc' },
        select: { position: true },
      });
      await tx.stage.create({
        data: {
          ...input,
          pipelineId,
          position: (last?.position ?? -1) + 1,
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
        },
      });
    });
    await this.integrations.audit(ctx, 'crm.stage.create', { type: 'pipeline', id: pipelineId });
    return this.get(pipelineId);
  }

  async updateStage(
    ctx: Ctx,
    ids: { pipelineId: string; stageId: string },
    expected: number,
    input: UpdateStage,
  ): Promise<PipelineView> {
    const { pipelineId, stageId } = ids;
    const { version: _version, ...data } = input;
    const result = await this.prisma.stage.updateMany({
      where: { id: stageId, pipelineId, version: expected, pipeline: { deletedAt: null } },
      data: { ...data, updatedBy: ctx.userId, version: { increment: 1 } },
    });
    if (result.count === 0) {
      throw conflictOrNotFound(
        'registro',
        await this.prisma.stage.findFirst({
          where: { id: stageId, pipelineId },
          select: { version: true },
        }),
      );
    }
    await this.integrations.audit(ctx, 'crm.stage.update', { type: 'stage', id: stageId });
    return this.get(pipelineId);
  }

  async removeStage(ctx: Ctx, pipelineId: string, stageId: string): Promise<PipelineView> {
    await this.prisma.$transaction(async (tx) => {
      const stage = await tx.stage.findFirst({ where: { id: stageId, pipelineId } });
      if (!stage) throw new NotFoundException('Etapa no encontrada');
      if (await tx.deal.count({ where: { stageId, deletedAt: null } })) {
        throw new ConflictException('La etapa tiene deals; muévalos antes de eliminarla');
      }
      // Los deals borrados lógicamente siguen apuntando a la etapa: pasan a la primera etapa restante.
      const fallback = await tx.stage.findFirst({
        where: { pipelineId, id: { not: stageId } },
        orderBy: { position: 'asc' },
      });
      const archived = await tx.deal.count({ where: { stageId } });
      if (archived > 0) {
        if (!fallback) throw new ConflictException('No se puede eliminar la única etapa');
        await tx.deal.updateMany({ where: { stageId }, data: { stageId: fallback.id } });
      }
      await tx.stage.delete({ where: { id: stageId } });
      const rest = await tx.stage.findMany({ where: { pipelineId }, orderBy: { position: 'asc' } });
      await Promise.all(
        rest.map((s, position) => tx.stage.update({ where: { id: s.id }, data: { position } })),
      );
    });
    await this.integrations.audit(ctx, 'crm.stage.delete', { type: 'stage', id: stageId });
    return this.get(pipelineId);
  }

  /** Reordena las etapas: `stageIds` debe ser una permutación exacta de las etapas del pipeline. */
  async reorder(ctx: Ctx, pipelineId: string, stageIds: string[]): Promise<PipelineView> {
    await this.prisma.$transaction(async (tx) => {
      const stages = await tx.stage.findMany({ where: { pipelineId }, select: { id: true } });
      const same =
        stages.length === stageIds.length &&
        new Set(stageIds).size === stageIds.length &&
        stages.every((s) => stageIds.includes(s.id));
      if (!same) {
        throw new UnprocessableEntityException(
          'stageIds debe contener exactamente las etapas del pipeline',
        );
      }
      await Promise.all(
        stageIds.map((id, position) =>
          tx.stage.update({
            where: { id },
            data: { position, updatedBy: ctx.userId, version: { increment: 1 } },
          }),
        ),
      );
    });
    await this.integrations.audit(ctx, 'crm.stage.reorder', { type: 'pipeline', id: pipelineId });
    return this.get(pipelineId);
  }
}
