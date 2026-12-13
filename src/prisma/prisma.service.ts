import { type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { auditPrisma } from '@konnectere/bff-kit';
import { PrismaClient } from '../generated/prisma/client.js';

/** Cliente Prisma 7 sobre `pg` (adapter). Un único pool por proceso. Se construye con `createPrismaService`. */
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(databaseUrl: string) {
    super({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  }

  async ping(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

/**
 * `PrismaService` con la extensión de auditoría de datos (`auditPrisma`): las escrituras y `$transaction` toman el
 * contexto de la request (actor, motivo, traza) y lo fijan como `knx.*` para el trigger de la base. Sin la migración
 * de auditoría o sin contexto no cambia nada (el trigger registra `system:<application_name>`).
 */
export function createPrismaService(databaseUrl: string): PrismaService {
  const base = new PrismaService(databaseUrl);
  const audited = auditPrisma(base);
  return Object.assign(audited, {
    ping: () => base.ping(),
    onModuleDestroy: () => base.onModuleDestroy(),
  });
}
