import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Ctx } from '../common/ctx.js';
import { conflictOrNotFound } from '../common/errors.js';
import { paginate, parseSort, type Page } from '../common/pagination.js';
import { assertRefs, tagSelect } from '../common/refs.js';
import type { Prisma } from '../generated/prisma/client.js';
import { dealContext } from '../integrations/event-context.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { BoardQuery, CreateDeal, DealQuery, MoveStage, UpdateDeal } from './deal.dto.js';

export const dealInclude = {
  tags: tagSelect,
  company: { select: { id: true, name: true } },
  contact: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true, kind: true, position: true } },
} satisfies Prisma.DealInclude;
export type DealView = Prisma.DealGetPayload<{ include: typeof dealInclude }>;

const SORTS = { createdAt: 'date', updatedAt: 'date', title: 'string', amount: 'decimal' } as const;
const BOARD_COLUMN_LIMIT = 50;

@Injectable()
export class DealsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
  ) {}

  list(query: DealQuery): Promise<Page<DealView>> {
    const sort = parseSort(query.sort, SORTS, { field: 'createdAt', dir: 'desc' });
    const kindOf = { open: 'OPEN', won: 'WON', lost: 'LOST' } as const;
    const filters: Prisma.DealWhereInput = {
      deletedAt: null,
      ...(query.pipelineId ? { pipelineId: query.pipelineId } : {}),
      ...(query.stageId ? { stageId: query.stageId } : {}),
      ...(query.companyId ? { companyId: query.companyId } : {}),
      ...(query.contactId ? { contactId: query.contactId } : {}),
      ...(query.ownerId ? { ownerId: query.ownerId } : {}),
      ...(query.currency ? { currency: query.currency } : {}),
      ...(query.status ? { stage: { kind: kindOf[query.status] } } : {}),
      ...(query.tagId ? { tags: { some: { id: query.tagId } } } : {}),
      ...(query.q ? { title: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    return paginate<DealView, Prisma.DealWhereInput>({
      limit: query.limit,
      cursor: query.cursor,
      sort,
      find: ({ after, orderBy, take }) =>
        this.prisma.deal.findMany({
          where: after ? { AND: [filters, after] } : filters,
          orderBy,
          take,
          include: dealInclude,
        }),
    });
  }

  /** Tablero kanban: una columna por etapa con sus primeros deals (más recientes) y el total real. */
  async board(query: BoardQuery) {
    const pipeline = query.pipelineId
      ? await this.prisma.pipeline.findFirst({
          where: { id: query.pipelineId, deletedAt: null },
          include: { stages: { orderBy: { position: 'asc' } } },
        })
      : await this.prisma.pipeline.findFirst({
          where: { deletedAt: null },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
          include: { stages: { orderBy: { position: 'asc' } } },
        });
    if (!pipeline) throw new NotFoundException('No hay pipelines configurados');
    const base: Prisma.DealWhereInput = {
      deletedAt: null,
      pipelineId: pipeline.id,
      ...(query.ownerId ? { ownerId: query.ownerId } : {}),
      ...(query.q ? { title: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    const columns = await Promise.all(
      pipeline.stages.map(async (stage) => {
        const where = { ...base, stageId: stage.id };
        const [count, deals] = await Promise.all([
          this.prisma.deal.count({ where }),
          this.prisma.deal.findMany({
            where,
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: BOARD_COLUMN_LIMIT,
            include: dealInclude,
          }),
        ]);
        return { stage, count, deals };
      }),
    );
    return { pipeline: { id: pipeline.id, name: pipeline.name }, columns };
  }

  async get(id: string): Promise<DealView> {
    const deal = await this.prisma.deal.findFirst({
      where: { id, deletedAt: null },
      include: dealInclude,
    });
    if (!deal) throw new NotFoundException('Deal no encontrado');
    return deal;
  }

  async create(ctx: Ctx, input: CreateDeal): Promise<DealView> {
    await assertRefs(this.prisma, {
      companyId: input.companyId,
      contactId: input.contactId,
      tagIds: input.tagIds,
    });
    const { tagIds, ownerId, pipelineId, stageId, probability, ...data } = input;
    const stage = await this.resolveStage(pipelineId, stageId);
    const owner = ownerId ?? ctx.userId;
    const deal = await this.prisma.deal.create({
      data: {
        ...data,
        pipelineId: stage.pipelineId,
        stageId: stage.id,
        probability: probability ?? stage.defaultProbability,
        closedAt: stage.kind === 'OPEN' ? null : new Date(),
        ownerId: owner,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
        ...(tagIds ? { tags: { connect: tagIds.map((id) => ({ id })) } } : {}),
      },
      include: dealInclude,
    });
    await this.integrations.audit(ctx, 'crm.deal.create', { type: 'deal', id: deal.id });
    await this.emitDeal(ctx, 'crm.deal.created', deal);
    await this.emitAssigned(ctx, deal);
    return deal;
  }

  async update(ctx: Ctx, id: string, expected: number, input: UpdateDeal): Promise<DealView> {
    await assertRefs(this.prisma, {
      companyId: input.companyId,
      contactId: input.contactId,
      tagIds: input.tagIds,
    });
    const { tagIds, version: _version, ...data } = input;
    const before = input.ownerId
      ? await this.prisma.deal.findFirst({
          where: { id, deletedAt: null },
          select: { ownerId: true },
        })
      : null;
    const deal = await this.prisma.$transaction(async (tx) => {
      const result = await tx.deal.updateMany({
        where: { id, version: expected, deletedAt: null },
        data: { ...data, updatedBy: ctx.userId, version: { increment: 1 } },
      });
      if (result.count === 0) {
        throw conflictOrNotFound(
          'registro',
          await tx.deal.findFirst({ where: { id, deletedAt: null }, select: { version: true } }),
        );
      }
      return tx.deal.update({
        where: { id },
        data: tagIds ? { tags: { set: tagIds.map((tagId) => ({ id: tagId })) } } : {},
        include: dealInclude,
      });
    });
    await this.integrations.audit(ctx, 'crm.deal.update', { type: 'deal', id });
    if (input.ownerId && before && before.ownerId !== input.ownerId) {
      await this.emitAssigned(ctx, deal, before.ownerId);
    }
    return deal;
  }

  /** Mueve el deal de etapa (kanban): ajusta probabilidad y cierre, y registra una actividad automática. */
  async moveStage(ctx: Ctx, id: string, expected: number, input: MoveStage): Promise<DealView> {
    const result = await this.prisma.$transaction(async (tx) => {
      const current = await tx.deal.findFirst({
        where: { id, deletedAt: null },
        include: { stage: true },
      });
      if (!current) throw new NotFoundException('Deal no encontrado');
      if (current.version !== expected) {
        throw conflictOrNotFound('registro', current);
      }
      const target = await tx.stage.findFirst({
        where: { id: input.stageId, pipelineId: current.pipelineId },
      });
      if (!target)
        throw new UnprocessableEntityException('La etapa no pertenece al pipeline del deal');
      const updated = await tx.deal.updateMany({
        where: { id, version: expected, deletedAt: null },
        data: {
          stageId: target.id,
          probability: input.probability ?? target.defaultProbability,
          closedAt: target.kind === 'OPEN' ? null : new Date(),
          updatedBy: ctx.userId,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) throw conflictOrNotFound('registro', { version: expected + 1 });
      if (target.id !== current.stageId) {
        await tx.activity.create({
          data: {
            type: 'NOTE',
            subject: `Etapa: ${current.stage.name} → ${target.name}`,
            system: true,
            completedAt: new Date(),
            dealId: id,
            companyId: current.companyId,
            contactId: current.contactId,
            ownerId: current.ownerId,
            createdBy: ctx.userId,
            updatedBy: ctx.userId,
          },
        });
      }
      return {
        deal: await tx.deal.findUniqueOrThrow({ where: { id }, include: dealInclude }),
        from: current.stage.name,
        to: target.name,
        moved: target.id !== current.stageId,
      };
    });
    await this.integrations.audit(
      ctx,
      'crm.deal.move-stage',
      { type: 'deal', id },
      {
        from: result.from,
        to: result.to,
      },
    );
    if (result.moved) {
      const { deal } = result;
      await this.emitDeal(ctx, 'crm.deal.stage_changed', deal, {
        changes: { stage: { before: result.from, after: result.to } },
      });
      if (deal.stage.kind !== 'OPEN') {
        await this.emitDeal(
          ctx,
          deal.stage.kind === 'WON' ? 'crm.deal.won' : 'crm.deal.lost',
          deal,
          deal.closedAt ? { deal: { closedAt: deal.closedAt.toISOString() } } : {},
        );
      }
    }
    return result.deal;
  }

  async remove(ctx: Ctx, id: string, expected: number): Promise<void> {
    const result = await this.prisma.deal.updateMany({
      where: { id, deletedAt: null, version: expected },
      data: { deletedAt: new Date(), updatedBy: ctx.userId, version: { increment: 1 } },
    });
    if (result.count === 0) {
      throw conflictOrNotFound(
        'registro',
        await this.prisma.deal.findFirst({
          where: { id, deletedAt: null },
          select: { version: true },
        }),
      );
    }
    await this.integrations.audit(ctx, 'crm.deal.delete', { type: 'deal', id });
  }

  private async resolveStage(pipelineId?: string, stageId?: string) {
    if (stageId) {
      const stage = await this.prisma.stage.findFirst({
        where: {
          id: stageId,
          pipeline: { deletedAt: null },
          ...(pipelineId ? { pipelineId } : {}),
        },
      });
      if (!stage)
        throw new UnprocessableEntityException('La etapa indicada no existe en el pipeline');
      return stage;
    }
    const pipeline = pipelineId
      ? await this.prisma.pipeline.findFirst({ where: { id: pipelineId, deletedAt: null } })
      : await this.prisma.pipeline.findFirst({
          where: { deletedAt: null },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        });
    if (!pipeline) throw new UnprocessableEntityException('No hay un pipeline configurado');
    const first = await this.prisma.stage.findFirst({
      where: { pipelineId: pipeline.id },
      orderBy: { position: 'asc' },
    });
    if (!first) throw new UnprocessableEntityException('El pipeline no tiene etapas');
    return first;
  }

  /** Emite un evento del deal; `dedupe` = `<id>:<version>`, estable por cambio (un reintento no duplica el aviso). */
  private emitDeal(
    ctx: Ctx,
    eventKey: string,
    deal: DealView,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    const base = dealContext(deal);
    const extraDeal = (extra.deal ?? {}) as Record<string, unknown>;
    return this.integrations.emit(ctx, {
      eventKey,
      resource: { type: 'deal', id: deal.id },
      context: {
        ...base,
        ...extra,
        deal: { ...(base.deal as Record<string, unknown>), ...extraDeal },
      },
      dedupe: `${deal.id}:${deal.version}`,
    });
  }

  /** Asignación a otra persona (como antes: asignarse a uno mismo no avisa). Contexto `assignee.id` + `owner.id`. */
  private async emitAssigned(ctx: Ctx, deal: DealView, previousOwner?: string): Promise<void> {
    if (deal.ownerId === ctx.userId) return;
    await this.emitDeal(ctx, 'crm.deal.assigned', deal, {
      assignee: { id: deal.ownerId },
      ...(previousOwner ? { previousOwner: { id: previousOwner } } : {}),
    });
  }
}
