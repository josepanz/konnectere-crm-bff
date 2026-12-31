import { Injectable, NotFoundException } from '@nestjs/common';
import type { Ctx } from '../common/ctx.js';
import { conflictOrNotFound } from '../common/errors.js';
import { assertAssignable, listOwner, ownedBy, ownerScope } from '../common/ownership.js';
import { paginate, parseSort, type Page, type SortSpec } from '../common/pagination.js';
import { assertRefs } from '../common/refs.js';
import type { Prisma } from '../generated/prisma/client.js';
import { activityContext } from '../integrations/event-context.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  ActivityQuery,
  CreateActivity,
  TimelineQuery,
  UpdateActivity,
} from './activity.dto.js';

export const activityInclude = {
  company: { select: { id: true, name: true } },
  contact: { select: { id: true, name: true } },
  deal: { select: { id: true, title: true } },
} satisfies Prisma.ActivityInclude;
export type ActivityView = Prisma.ActivityGetPayload<{ include: typeof activityInclude }>;

const SORTS = { createdAt: 'date', updatedAt: 'date', dueAt: 'date', subject: 'string' } as const;

/** Rango de vencimiento. Ordenar por vencimiento deja fuera las actividades sin fecha (el campo de orden no puede ser nulo). */
function dueFilter(
  query: Pick<ActivityQuery, 'overdue' | 'dueFrom' | 'dueTo'>,
  sortField: string,
): Prisma.DateTimeNullableFilter {
  return {
    ...(query.overdue ? { lt: new Date() } : {}),
    ...(query.dueFrom ? { gte: query.dueFrom } : {}),
    ...(query.dueTo ? { lte: query.dueTo } : {}),
    ...(sortField === 'dueAt' ? { not: null } : {}),
  };
}

function completionFilter(completed: boolean | undefined): Prisma.ActivityWhereInput {
  if (completed === undefined) return {};
  return completed ? { completedAt: { not: null } } : { completedAt: null };
}

@Injectable()
export class ActivitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
  ) {}

  list(query: ActivityQuery, ctx: Ctx): Promise<Page<ActivityView>> {
    const scope = ownerScope(ctx, 'activities');
    const sort = parseSort(query.sort, SORTS, { field: 'createdAt', dir: 'desc' });
    const dueAt = dueFilter(query, sort.field);
    const filters: Prisma.ActivityWhereInput = {
      deletedAt: null,
      ...(query.type ? { type: query.type } : {}),
      ...listOwner(scope, query.ownerId),
      ...(query.companyId ? { companyId: query.companyId } : {}),
      ...(query.contactId ? { contactId: query.contactId } : {}),
      ...(query.dealId ? { dealId: query.dealId } : {}),
      ...(query.system === false ? { system: false } : {}),
      ...completionFilter(query.completed),
      ...(query.overdue ? { completedAt: null } : {}),
      ...(Object.keys(dueAt).length > 0 ? { dueAt } : {}),
      ...(query.q ? { subject: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    return this.page(filters, sort, query);
  }

  /**
   * Línea de tiempo de una empresa: sus actividades y las de sus contactos y deals. 404 si la empresa no es visible
   * para el usuario; las actividades respetan además el alcance de `activities`.
   */
  async companyTimeline(
    companyId: string,
    query: TimelineQuery,
    ctx: Ctx,
  ): Promise<Page<ActivityView>> {
    const scopes = {
      parent: ownerScope(ctx, 'companies'),
      activities: ownerScope(ctx, 'activities'),
    };
    const company = await this.prisma.company.findFirst({
      where: { id: companyId, deletedAt: null, ...ownedBy(scopes.parent.read) },
      select: { id: true },
    });
    if (!company) throw new NotFoundException('Empresa no encontrada');
    return this.page(
      {
        deletedAt: null,
        ...ownedBy(scopes.activities.read),
        OR: [
          { companyId },
          { contact: { companyId, deletedAt: null } },
          { deal: { companyId, deletedAt: null } },
        ],
      },
      { field: 'createdAt', dir: 'desc', kind: 'date' },
      query,
    );
  }

  /** Línea de tiempo de un contacto: sus actividades y las de sus deals (mismo alcance que la de empresa). */
  async contactTimeline(
    contactId: string,
    query: TimelineQuery,
    ctx: Ctx,
  ): Promise<Page<ActivityView>> {
    const scopes = {
      parent: ownerScope(ctx, 'contacts'),
      activities: ownerScope(ctx, 'activities'),
    };
    const contact = await this.prisma.contact.findFirst({
      where: { id: contactId, deletedAt: null, ...ownedBy(scopes.parent.read) },
      select: { id: true },
    });
    if (!contact) throw new NotFoundException('Contacto no encontrado');
    return this.page(
      {
        deletedAt: null,
        ...ownedBy(scopes.activities.read),
        OR: [{ contactId }, { deal: { contactId, deletedAt: null } }],
      },
      { field: 'createdAt', dir: 'desc', kind: 'date' },
      query,
    );
  }

  private page(
    filters: Prisma.ActivityWhereInput,
    sort: SortSpec,
    query: { cursor?: string | undefined; limit: number },
  ): Promise<Page<ActivityView>> {
    return paginate<ActivityView, Prisma.ActivityWhereInput>({
      limit: query.limit,
      cursor: query.cursor,
      sort,
      find: ({ after, orderBy, take }) =>
        this.prisma.activity.findMany({
          where: after ? { AND: [filters, after] } : filters,
          orderBy,
          take,
          include: activityInclude,
        }),
    });
  }

  /** 404 también si existe pero no es del usuario (sin `crm:activities.read.all`). */
  async get(id: string, ctx: Ctx): Promise<ActivityView> {
    const scope = ownerScope(ctx, 'activities');
    const activity = await this.prisma.activity.findFirst({
      where: { id, deletedAt: null, ...ownedBy(scope.read) },
      include: activityInclude,
    });
    if (!activity) throw new NotFoundException('Actividad no encontrada');
    return activity;
  }

  async create(ctx: Ctx, input: CreateActivity): Promise<ActivityView> {
    const scope = ownerScope(ctx, 'activities');
    assertAssignable(scope, input.ownerId);
    await assertRefs(this.prisma, input);
    const { ownerId, ...data } = input;
    const activity = await this.prisma.activity.create({
      data: {
        ...data,
        ownerId: ownerId ?? ctx.userId,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      },
      include: activityInclude,
    });
    await this.integrations.audit(ctx, 'crm.activity.create', {
      type: 'activity',
      id: activity.id,
    });
    await this.emitAssigned(ctx, activity);
    return activity;
  }

  async update(
    ctx: Ctx,
    id: string,
    expected: number,
    input: UpdateActivity,
  ): Promise<ActivityView> {
    const scope = ownerScope(ctx, 'activities');
    assertAssignable(scope, input.ownerId);
    const mine = ownedBy(scope.write);
    await assertRefs(this.prisma, input);
    const { completed, version: _version, ...data } = input;
    const before = input.ownerId
      ? await this.prisma.activity.findFirst({
          where: { id, deletedAt: null, ...mine },
          select: { ownerId: true },
        })
      : null;
    const activity = await this.prisma.$transaction(async (tx) => {
      const result = await tx.activity.updateMany({
        where: { id, version: expected, deletedAt: null, ...mine },
        data: {
          ...data,
          ...(completed === undefined ? {} : { completedAt: completed ? new Date() : null }),
          // Si cambia el vencimiento se vuelve a avisar cuando venza.
          ...(data.dueAt !== undefined ? { overdueNotifiedAt: null } : {}),
          updatedBy: ctx.userId,
          version: { increment: 1 },
        },
      });
      if (result.count === 0) {
        throw conflictOrNotFound(
          'registro',
          await tx.activity.findFirst({
            where: { id, deletedAt: null, ...mine },
            select: { version: true },
          }),
        );
      }
      return tx.activity.findUniqueOrThrow({ where: { id }, include: activityInclude });
    });
    await this.integrations.audit(ctx, 'crm.activity.update', { type: 'activity', id });
    if (before && before.ownerId !== activity.ownerId) await this.emitAssigned(ctx, activity);
    return activity;
  }

  async remove(ctx: Ctx, id: string, expected: number): Promise<void> {
    const scope = ownerScope(ctx, 'activities');
    const mine = ownedBy(scope.write);
    const result = await this.prisma.activity.updateMany({
      where: { id, deletedAt: null, version: expected, ...mine },
      data: { deletedAt: new Date(), updatedBy: ctx.userId, version: { increment: 1 } },
    });
    if (result.count === 0) {
      throw conflictOrNotFound(
        'registro',
        await this.prisma.activity.findFirst({
          where: { id, deletedAt: null, ...mine },
          select: { version: true },
        }),
      );
    }
    await this.integrations.audit(ctx, 'crm.activity.delete', { type: 'activity', id });
  }

  /** Asignación a otra persona (asignarse a uno mismo o una actividad del sistema no avisan). */
  private emitAssigned(ctx: Ctx, activity: ActivityView): Promise<void> {
    if (activity.system || activity.ownerId === ctx.userId) return Promise.resolve();
    return this.integrations.emit(ctx, {
      eventKey: 'crm.activity.assigned',
      resource: { type: 'activity', id: activity.id },
      context: { ...activityContext(activity), assignee: { id: activity.ownerId } },
      dedupe: `${activity.id}:${activity.version}`,
    });
  }
}
