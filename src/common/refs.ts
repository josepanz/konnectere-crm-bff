import { UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

type Db = PrismaService | Prisma.TransactionClient;

export interface Refs {
  companyId?: string | null | undefined;
  contactId?: string | null | undefined;
  dealId?: string | null | undefined;
  tagIds?: readonly string[] | undefined;
}

/** Verifica que las referencias existan (y no estén borradas); 422 si alguna no. */
export async function assertRefs(db: Db, refs: Refs): Promise<void> {
  const checks: Promise<void>[] = [];
  const must = (ok: Promise<boolean>, message: string): void => {
    checks.push(
      ok.then((exists) => {
        if (!exists) throw new UnprocessableEntityException(message);
      }),
    );
  };
  if (refs.companyId)
    must(
      db.company.count({ where: { id: refs.companyId, deletedAt: null } }).then((n) => n === 1),
      'La empresa indicada no existe',
    );
  if (refs.contactId)
    must(
      db.contact.count({ where: { id: refs.contactId, deletedAt: null } }).then((n) => n === 1),
      'El contacto indicado no existe',
    );
  if (refs.dealId)
    must(
      db.deal.count({ where: { id: refs.dealId, deletedAt: null } }).then((n) => n === 1),
      'El deal indicado no existe',
    );
  if (refs.tagIds && refs.tagIds.length > 0) {
    const unique = [...new Set(refs.tagIds)];
    must(
      db.tag.count({ where: { id: { in: unique } } }).then((n) => n === unique.length),
      'Alguna etiqueta indicada no existe',
    );
  }
  await Promise.all(checks);
}

export const tagSelect = { select: { id: true, name: true, color: true } } as const;
