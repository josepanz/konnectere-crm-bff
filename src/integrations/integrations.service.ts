import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { Ctx } from '../common/ctx.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AuditPort,
  DeliveryError,
  NotifierPort,
  type AuditEvent,
  type NotificationMessage,
} from './ports.js';

const OUTBOX_LOCK = 7301;
const OVERDUE_LOCK = 7302;
const PURGE_LOCK = 7303;
const DAY_MS = 86_400_000;
const BATCH = 50;

interface OutboxRow {
  id: string;
  kind: 'NOTIFICATION' | 'AUDIT';
  payload: Prisma.JsonValue;
  idempotencyKey: string;
  attempts: number;
}

type Db = PrismaService | Prisma.TransactionClient;

/**
 * Punto único de las integraciones opcionales. **Nunca lanza**: un destino caído sólo genera un warn y, con el
 * adaptador `http`, un registro en el outbox que el worker reintenta con backoff y un advisory lock de Postgres.
 */
@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly notifier: NotifierPort,
    private readonly auditPort: AuditPort,
  ) {}

  /** Registra un evento de auditoría de una operación de negocio. */
  async audit(
    ctx: Ctx,
    action: string,
    resource: { type: string; id: string },
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    const adapter = this.config.integrations.audit.adapter;
    if (adapter === 'none') return;
    const event: AuditEvent = {
      actor: { userId: ctx.userId, provider: ctx.provider },
      action,
      resource,
      module: 'crm',
      outcome: 'success',
      ...(metadata ? { metadata } : {}),
      requestId: ctx.requestId,
      occurredAt: new Date().toISOString(),
    };
    const key = `crm-audit-${randomUUID()}`;
    await this.dispatch(
      { kind: 'AUDIT', adapter, payload: event as unknown as Prisma.InputJsonValue, key },
      () => this.auditPort.record(event, key),
    );
  }

  /** Avisa a un usuario. `message.key` evita duplicados aunque el hecho se procese dos veces. */
  async notify(message: NotificationMessage): Promise<void> {
    const adapter = this.config.integrations.notifier.adapter;
    if (adapter === 'none') return;
    await this.dispatch(
      {
        kind: 'NOTIFICATION',
        adapter,
        payload: message as unknown as Prisma.InputJsonValue,
        key: message.key,
      },
      () => this.notifier.send(message),
    );
  }

  /** Enlace absoluto a una pantalla del CRM (para las notificaciones). */
  link(path: string): string {
    return `${this.config.integrations.notifier.appUrl}/crm${path}`;
  }

  /** Espera las entregas inmediatas en vuelo (tests y apagado ordenado). */
  async flush(): Promise<void> {
    await Promise.allSettled([...this.pending]);
  }

  private async dispatch(
    job: {
      kind: 'NOTIFICATION' | 'AUDIT';
      adapter: 'log' | 'http';
      payload: Prisma.InputJsonValue;
      key: string;
    },
    send: () => Promise<void>,
  ): Promise<void> {
    const { kind, adapter, payload, key } = job;
    try {
      if (adapter === 'log') {
        await send();
        return;
      }
      const row = await this.prisma.outboxEvent.create({
        data: { kind, payload, idempotencyKey: key },
      });
      const task = this.attempt(this.prisma, { ...row, payload: row.payload });
      this.pending.add(task);
      void task.finally(() => this.pending.delete(task));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
      this.logger.warn(`integración ${kind} no registrada: ${describe(error)}`);
    }
  }

  /** Un intento de entrega; actualiza la fila del outbox. No lanza. */
  private async attempt(db: Db, row: OutboxRow): Promise<void> {
    try {
      await this.deliver(row);
      await db.outboxEvent.update({
        where: { id: row.id },
        data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
      });
    } catch (error) {
      const attempts = row.attempts + 1;
      const permanent = error instanceof DeliveryError && error.permanent;
      const dead = permanent || attempts >= this.config.integrations.outboxMaxAttempts;
      this.logger.warn(
        `entrega ${row.kind} ${row.idempotencyKey} falló (${attempts}): ${describe(error)}${dead ? ' [descartada]' : ''}`,
      );
      try {
        await db.outboxEvent.update({
          where: { id: row.id },
          data: {
            attempts,
            status: dead ? 'DEAD' : 'PENDING',
            lastError: describe(error).slice(0, 500),
            nextAttemptAt: new Date(Date.now() + backoffMs(attempts)),
          },
        });
      } catch (dbError) {
        this.logger.warn(`outbox ${row.id} sin actualizar: ${describe(dbError)}`);
      }
    }
  }

  private async deliver(row: OutboxRow): Promise<void> {
    if (row.kind === 'NOTIFICATION') {
      await this.notifier.send(row.payload as unknown as NotificationMessage);
    } else {
      await this.auditPort.record(row.payload as unknown as AuditEvent, row.idempotencyKey);
    }
  }

  /** Reintenta lo pendiente y vencido. Un único proceso a la vez (advisory lock). Devuelve cuántas filas procesó. */
  async processOutbox(now: Date = new Date()): Promise<number> {
    return this.withLock(OUTBOX_LOCK, async (tx) => {
      const rows = await tx.outboxEvent.findMany({
        where: { status: 'PENDING', nextAttemptAt: { lte: now } },
        orderBy: { nextAttemptAt: 'asc' },
        take: BATCH,
      });
      for (const row of rows) await this.attempt(tx, row);
      return rows.length;
    });
  }

  /** Purga las filas SENT y DEAD más viejas que la retención configurada. Devuelve cuántas borró. */
  async purgeOutbox(now: Date = new Date()): Promise<number> {
    const { outboxSentRetentionDays: sent, outboxDeadRetentionDays: dead } =
      this.config.integrations;
    return this.withLock(PURGE_LOCK, async (tx) => {
      let total = 0;
      if (sent > 0) {
        const cutoff = new Date(now.getTime() - sent * DAY_MS);
        total += (
          await tx.outboxEvent.deleteMany({ where: { status: 'SENT', createdAt: { lt: cutoff } } })
        ).count;
      }
      if (dead > 0) {
        const cutoff = new Date(now.getTime() - dead * DAY_MS);
        total += (
          await tx.outboxEvent.deleteMany({ where: { status: 'DEAD', createdAt: { lt: cutoff } } })
        ).count;
      }
      return total;
    });
  }

  /** Avisa una sola vez al owner de cada actividad vencida sin completar. Devuelve cuántas notificó. */
  async scanOverdue(now: Date = new Date()): Promise<number> {
    if (this.config.integrations.notifier.adapter === 'none') return 0;
    return this.withLock(OVERDUE_LOCK, async (tx) => {
      const due = await tx.activity.findMany({
        where: {
          deletedAt: null,
          completedAt: null,
          overdueNotifiedAt: null,
          dueAt: { lt: now },
          system: false,
        },
        orderBy: { dueAt: 'asc' },
        take: BATCH,
      });
      for (const activity of due) {
        await this.notify({
          userId: activity.ownerId,
          title: 'Actividad vencida',
          text: activity.subject,
          severity: 'warning',
          link: this.link('/activities'),
          data: { activityId: activity.id, dueAt: activity.dueAt?.toISOString() },
          key: `crm.activity-overdue:${activity.id}`,
        });
        await tx.activity.update({
          where: { id: activity.id },
          data: { overdueNotifiedAt: now },
        });
      }
      return due.length;
    });
  }

  private async withLock(
    key: number,
    work: (tx: Prisma.TransactionClient) => Promise<number>,
  ): Promise<number> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const [row] = await tx.$queryRaw<{ locked: boolean }[]>`
            SELECT pg_try_advisory_xact_lock(${key}) AS locked`;
          if (!row?.locked) return 0;
          return work(tx);
        },
        { timeout: 120_000, maxWait: 5_000 },
      );
    } catch (error) {
      this.logger.warn(`tarea de integración (lock ${key}) falló: ${describe(error)}`);
      return 0;
    }
  }
}

export function backoffMs(attempts: number): number {
  return Math.min(30_000 * 2 ** Math.max(attempts - 1, 0), 3_600_000);
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
