import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Ctx } from '../common/ctx.js';
import { conflictOrNotFound } from '../common/errors.js';
import {
  assertAssignable,
  listOwner,
  ownedBy,
  ownerScope,
  type OwnerScope,
} from '../common/ownership.js';
import { paginate, parseSort, type Page } from '../common/pagination.js';
import { assertRefs, tagSelect } from '../common/refs.js';
import { Prisma } from '../generated/prisma/client.js';
import { contactContext } from '../integrations/event-context.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ContactQuery, CreateContact, UpdateContact } from './contact.dto.js';

export const contactInclude = {
  tags: tagSelect,
  company: { select: { id: true, name: true } },
} satisfies Prisma.ContactInclude;
export type ContactView = Prisma.ContactGetPayload<{ include: typeof contactInclude }>;

const SORTS = { createdAt: 'date', updatedAt: 'date', name: 'string' } as const;

export function contactWhere(
  query: Pick<ContactQuery, 'q' | 'ownerId' | 'companyId' | 'tagId'>,
  scope: OwnerScope,
) {
  return {
    deletedAt: null,
    ...listOwner(scope, query.ownerId),
    ...(query.companyId ? { companyId: query.companyId } : {}),
    ...(query.tagId ? { tags: { some: { id: query.tagId } } } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: 'insensitive' as const } },
            { email: { contains: query.q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  } satisfies Prisma.ContactWhereInput;
}

@Injectable()
export class ContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
  ) {}

  list(query: ContactQuery, ctx: Ctx): Promise<Page<ContactView>> {
    const scope = ownerScope(ctx, 'contacts');
    const sort = parseSort(query.sort, SORTS, { field: 'createdAt', dir: 'desc' });
    const filters = contactWhere(query, scope);
    return paginate<ContactView, Prisma.ContactWhereInput>({
      limit: query.limit,
      cursor: query.cursor,
      sort,
      find: ({ after, orderBy, take }) =>
        this.prisma.contact.findMany({
          where: after ? { AND: [filters, after] } : filters,
          orderBy,
          take,
          include: contactInclude,
        }),
    });
  }

  /** 404 también si existe pero no es del usuario (sin `crm:contacts.read.all`). */
  async get(id: string, ctx: Ctx): Promise<ContactView> {
    const scope = ownerScope(ctx, 'contacts');
    const contact = await this.prisma.contact.findFirst({
      where: { id, deletedAt: null, ...ownedBy(scope.read) },
      include: contactInclude,
    });
    if (!contact) throw new NotFoundException('Contacto no encontrado');
    return contact;
  }

  async create(ctx: Ctx, input: CreateContact): Promise<ContactView> {
    const scope = ownerScope(ctx, 'contacts');
    assertAssignable(scope, input.ownerId);
    await assertRefs(this.prisma, { companyId: input.companyId, tagIds: input.tagIds });
    const { tagIds, ownerId, ...data } = input;
    const tags = tagIds ? { connect: tagIds.map((id) => ({ id })) } : undefined;
    try {
      const contact = await this.prisma.$transaction(async (tx) => {
        const existing = data.email
          ? await tx.contact.findUnique({ where: { email: data.email } })
          : null;
        if (existing && existing.deletedAt === null) {
          throw new ConflictException('Ya existe un contacto con ese email');
        }
        if (existing) {
          // Reutiliza el registro borrado (el email es único): se restaura con los datos nuevos.
          return tx.contact.update({
            where: { id: existing.id },
            data: {
              ...data,
              deletedAt: null,
              ownerId: ownerId ?? ctx.userId,
              updatedBy: ctx.userId,
              version: { increment: 1 },
              ...(tags ? { tags: { set: tags.connect } } : { tags: { set: [] } }),
            },
            include: contactInclude,
          });
        }
        return tx.contact.create({
          data: {
            ...data,
            ownerId: ownerId ?? ctx.userId,
            createdBy: ctx.userId,
            updatedBy: ctx.userId,
            ...(tags ? { tags } : {}),
          },
          include: contactInclude,
        });
      });
      await this.integrations.audit(ctx, 'crm.contact.create', { type: 'contact', id: contact.id });
      await this.integrations.emit(ctx, {
        eventKey: 'crm.contact.created',
        resource: { type: 'contact', id: contact.id },
        context: contactContext(contact),
        dedupe: `${contact.id}:${contact.version}`,
      });
      return contact;
    } catch (error) {
      throw mapEmailConflict(error);
    }
  }

  async update(ctx: Ctx, id: string, expected: number, input: UpdateContact): Promise<ContactView> {
    const scope = ownerScope(ctx, 'contacts');
    assertAssignable(scope, input.ownerId);
    await assertRefs(this.prisma, { companyId: input.companyId, tagIds: input.tagIds });
    const { tagIds, version: _version, ...data } = input;
    const mine = ownedBy(scope.write);
    try {
      const contact = await this.prisma.$transaction(async (tx) => {
        const result = await tx.contact.updateMany({
          where: { id, version: expected, deletedAt: null, ...mine },
          data: { ...data, updatedBy: ctx.userId, version: { increment: 1 } },
        });
        if (result.count === 0) {
          throw conflictOrNotFound(
            'registro',
            await tx.contact.findFirst({
              where: { id, deletedAt: null, ...mine },
              select: { version: true },
            }),
          );
        }
        return tx.contact.update({
          where: { id },
          data: tagIds ? { tags: { set: tagIds.map((tagId) => ({ id: tagId })) } } : {},
          include: contactInclude,
        });
      });
      await this.integrations.audit(ctx, 'crm.contact.update', { type: 'contact', id });
      return contact;
    } catch (error) {
      throw mapEmailConflict(error);
    }
  }

  async remove(ctx: Ctx, id: string, expected: number): Promise<void> {
    const scope = ownerScope(ctx, 'contacts');
    const mine = ownedBy(scope.write);
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.contact.updateMany({
        where: { id, deletedAt: null, version: expected, ...mine },
        data: { deletedAt: new Date(), updatedBy: ctx.userId, version: { increment: 1 } },
      });
      if (result.count === 0) {
        throw conflictOrNotFound(
          'registro',
          await tx.contact.findFirst({
            where: { id, deletedAt: null, ...mine },
            select: { version: true },
          }),
        );
      }
      await tx.deal.updateMany({ where: { contactId: id }, data: { contactId: null } });
      await tx.activity.updateMany({ where: { contactId: id }, data: { contactId: null } });
    });
    await this.integrations.audit(ctx, 'crm.contact.delete', { type: 'contact', id });
  }
}

function mapEmailConflict(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return new ConflictException('Ya existe un contacto con ese email');
  }
  return error;
}
