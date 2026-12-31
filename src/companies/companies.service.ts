import { Injectable, NotFoundException } from '@nestjs/common';
import type { Ctx } from '../common/ctx.js';
import { conflictOrNotFound } from '../common/errors.js';
import { assertAssignable, listOwner, ownedBy, ownerScope } from '../common/ownership.js';
import { paginate, parseSort, type Page } from '../common/pagination.js';
import { assertRefs, tagSelect } from '../common/refs.js';
import type { Prisma } from '../generated/prisma/client.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CompanyQuery, CreateCompany, UpdateCompany } from './company.dto.js';

const include = { tags: tagSelect } satisfies Prisma.CompanyInclude;
export type CompanyView = Prisma.CompanyGetPayload<{ include: typeof include }>;

const SORTS = { createdAt: 'date', updatedAt: 'date', name: 'string' } as const;

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
  ) {}

  async list(query: CompanyQuery, ctx: Ctx): Promise<Page<CompanyView>> {
    const scope = ownerScope(ctx, 'companies');
    const sort = parseSort(query.sort, SORTS, { field: 'createdAt', dir: 'desc' });
    const filters: Prisma.CompanyWhereInput = {
      deletedAt: null,
      ...listOwner(scope, query.ownerId),
      ...(query.industry ? { industry: { equals: query.industry, mode: 'insensitive' } } : {}),
      ...(query.size ? { size: query.size } : {}),
      ...(query.tagId ? { tags: { some: { id: query.tagId } } } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { taxId: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return paginate<CompanyView, Prisma.CompanyWhereInput>({
      limit: query.limit,
      cursor: query.cursor,
      sort,
      find: ({ after, orderBy, take }) =>
        this.prisma.company.findMany({
          where: after ? { AND: [filters, after] } : filters,
          orderBy,
          take,
          include,
        }),
    });
  }

  /** 404 también si existe pero no es del usuario (sin `crm:companies.read.all`). */
  async get(id: string, ctx: Ctx): Promise<CompanyView> {
    const scope = ownerScope(ctx, 'companies');
    const company = await this.prisma.company.findFirst({
      where: { id, deletedAt: null, ...ownedBy(scope.read) },
      include,
    });
    if (!company) throw new NotFoundException('Empresa no encontrada');
    return company;
  }

  async create(ctx: Ctx, input: CreateCompany): Promise<CompanyView> {
    const scope = ownerScope(ctx, 'companies');
    assertAssignable(scope, input.ownerId);
    await assertRefs(this.prisma, { tagIds: input.tagIds });
    const { tagIds, ownerId, ...data } = input;
    const company = await this.prisma.company.create({
      data: {
        ...data,
        ownerId: ownerId ?? ctx.userId,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
        ...(tagIds ? { tags: { connect: tagIds.map((id) => ({ id })) } } : {}),
      },
      include,
    });
    await this.integrations.audit(ctx, 'crm.company.create', { type: 'company', id: company.id });
    return company;
  }

  async update(ctx: Ctx, id: string, expected: number, input: UpdateCompany): Promise<CompanyView> {
    const scope = ownerScope(ctx, 'companies');
    assertAssignable(scope, input.ownerId);
    await assertRefs(this.prisma, { tagIds: input.tagIds });
    const { tagIds, version: _version, ...data } = input;
    const mine = ownedBy(scope.write);
    const company = await this.prisma.$transaction(async (tx) => {
      const result = await tx.company.updateMany({
        where: { id, version: expected, deletedAt: null, ...mine },
        data: { ...data, updatedBy: ctx.userId, version: { increment: 1 } },
      });
      if (result.count === 0) {
        throw conflictOrNotFound(
          'registro',
          await tx.company.findFirst({
            where: { id, deletedAt: null, ...mine },
            select: { version: true },
          }),
        );
      }
      return tx.company.update({
        where: { id },
        data: tagIds ? { tags: { set: tagIds.map((tagId) => ({ id: tagId })) } } : {},
        include,
      });
    });
    await this.integrations.audit(ctx, 'crm.company.update', { type: 'company', id });
    return company;
  }

  async remove(ctx: Ctx, id: string, expected: number): Promise<void> {
    const scope = ownerScope(ctx, 'companies');
    const mine = ownedBy(scope.write);
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.company.updateMany({
        where: { id, deletedAt: null, version: expected, ...mine },
        data: { deletedAt: new Date(), updatedBy: ctx.userId, version: { increment: 1 } },
      });
      if (result.count === 0) {
        throw conflictOrNotFound(
          'registro',
          await tx.company.findFirst({
            where: { id, deletedAt: null, ...mine },
            select: { version: true },
          }),
        );
      }
      // Los registros que la referenciaban quedan sin empresa (no apuntan a un registro borrado).
      await tx.contact.updateMany({ where: { companyId: id }, data: { companyId: null } });
      await tx.deal.updateMany({ where: { companyId: id }, data: { companyId: null } });
      await tx.activity.updateMany({ where: { companyId: id }, data: { companyId: null } });
    });
    await this.integrations.audit(ctx, 'crm.company.delete', { type: 'company', id });
  }
}
