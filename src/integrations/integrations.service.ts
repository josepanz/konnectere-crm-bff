import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { Ctx } from '../common/ctx.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { activityContext } from './event-context.js';
import { CRM_EVENTS } from './events.js';
import {
  AuditPort,
  DeliveryError,
  EventsPort,
  type AuditEvent,
  type EventEmission,
  type LegacyNotification,
} from './ports.js';

/**
 * `AUDIT` y `NOTIFICATION` viven en `outbox_event` (tabla compartida con las réplicas anteriores); `EVENT` vive en
 * `event_outbox`, que las réplicas anteriores no leen. `NOTIFICATION` es histórico (deprecado): ya no se crea.
 */
type OutboxKind = 'AUDIT' | 'EVENT' | 'NOTIFICATION';

/** Pedido de emisión: el CRM sólo informa el hecho y su contexto; las reglas de content deciden a quién avisar. */
export interface EmitInput {
  eventKey: string;
  resource: { type: string; id: string };
  context: Record<string, unknown>;
  /** Clave estable del hecho de negocio (ej. `<deal.id>:<version>`); se le antepone el `eventKey`. */
  dedupe: string;
}

const OUTBOX_LOCK = 7301;
const OVERDUE_LOCK = 7302;
const PURGE_LOCK = 7303;
const EVENT_OUTBOX_LOCK = 7304;
const DAY_MS = 86_400_000;
const BATCH = 50;

interface OutboxRow {
  id: string;
  kind: OutboxKind;
  payload: Prisma.JsonValue;
  idempotencyKey: string;
  attempts: number;
}

type Db = PrismaService | Prisma.TransactionClient;

/** Superficie común de `outbox_event` y `event_outbox` (mismas columnas de cola). */
interface BoxDelegate {
  create(args: { data: Record<string, unknown> }): Promise<OutboxRow>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
  findMany(args: Record<string, unknown>): Promise<OutboxRow[]>;
  deleteMany(args: { where: Record<string, unknown> }): Promise<{ count: number }>;
}

function box(db: Db, kind: OutboxKind): BoxDelegate {
  return (kind === 'EVENT' ? db.eventOutbox : db.outboxEvent) as unknown as BoxDelegate;
}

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
    private readonly events: EventsPort,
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

  /**
   * Emite un hecho de negocio al motor de reglas de content. Nunca lanza. La `Idempotency-Key` es
   * `<eventKey>:<dedupe>`: el mismo hecho procesado dos veces no avisa dos veces.
   */
  async emit(ctx: Ctx | null, input: EmitInput): Promise<void> {
    const adapter = this.config.integrations.events.adapter;
    if (adapter === 'none') return;
    const emission: EventEmission = {
      eventKey: input.eventKey,
      ...(ctx ? { actor: { id: ctx.userId } } : {}),
      resource: input.resource,
      context: input.context,
      occurredAt: new Date().toISOString(),
      key: `${input.eventKey}:${input.dedupe}`.slice(0, 128),
      ...(ctx ? { requestId: ctx.requestId } : {}),
    };
    await this.dispatch(
      {
        kind: 'EVENT',
        adapter,
        payload: emission as unknown as Prisma.InputJsonValue,
        key: emission.key,
      },
      () => this.events.emit(emission),
    );
  }

  /**
   * Declara el catálogo `crm.*` en content (best-effort): reintenta con backoff y devuelve `false` si se agotaron los
   * intentos o el contrato fue rechazado. Nunca lanza ni bloquea a quien lo invoca sin `await`.
   */
  async declareEvents(
    options: {
      maxAttempts?: number;
      delayMs?: (attempt: number) => number;
      signal?: AbortSignal;
    } = {},
  ): Promise<boolean> {
    if (this.config.integrations.events.adapter === 'none') return false;
    const {
      maxAttempts = 8,
      delayMs = (n) => Math.min(5_000 * 2 ** (n - 1), 300_000),
      signal,
    } = options;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (signal?.aborted) return false;
      try {
        await this.events.declare(CRM_EVENTS);
        this.logger.log(`eventos crm.* declarados en content (${CRM_EVENTS.length})`);
        return true;
      } catch (error) {
        const permanent = error instanceof DeliveryError && error.permanent;
        this.logger.warn(
          `declaración de eventos falló (${attempt}/${maxAttempts}): ${describe(error)}${permanent ? ' [rechazada]' : ''}`,
        );
        if (permanent || attempt === maxAttempts) return false;
        await sleep(delayMs(attempt), signal);
      }
    }
    return false;
  }

  /** Espera las entregas inmediatas en vuelo (tests y apagado ordenado). */
  async flush(): Promise<void> {
    await Promise.allSettled([...this.pending]);
  }

  private async dispatch(
    job: {
      kind: OutboxKind;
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
      const row = await box(this.prisma, kind).create({
        data: { ...(kind === 'EVENT' ? {} : { kind }), payload, idempotencyKey: key },
      });
      const task = this.attempt(this.prisma, { ...row, kind, payload: row.payload });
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
      await box(db, row.kind).update({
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
        await box(db, row.kind).update({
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
    if (row.kind === 'EVENT') {
      await this.events.emit(row.payload as unknown as EventEmission);
    } else if (row.kind === 'NOTIFICATION') {
      // DEPRECADO: sólo drena filas `NOTIFICATION` creadas por versiones anteriores (avisos directos a
      // /internal/messages). Ya no se crean; se puede retirar cuando `outbox_event` no tenga ninguna pendiente.
      await this.events.sendLegacyNotification(row.payload as unknown as LegacyNotification);
    } else {
      await this.auditPort.record(row.payload as unknown as AuditEvent, row.idempotencyKey);
    }
  }

  /** Reintenta lo pendiente y vencido de `outbox_event` (auditoría y avisos históricos). Devuelve cuántas filas procesó. */
  processOutbox(now: Date = new Date()): Promise<number> {
    return this.drain(OUTBOX_LOCK, undefined, now);
  }

  /** Reintenta los eventos del motor de reglas (`event_outbox`, lock propio). Devuelve cuántas filas procesó. */
  processEventOutbox(now: Date = new Date()): Promise<number> {
    return this.drain(EVENT_OUTBOX_LOCK, 'EVENT', now);
  }

  /** Un único proceso a la vez por cola (advisory lock). */
  private drain(lock: number, kind: OutboxKind | undefined, now: Date): Promise<number> {
    return this.withLock(lock, async (tx) => {
      const rows = await box(tx, kind ?? 'AUDIT').findMany({
        where: { status: 'PENDING', nextAttemptAt: { lte: now } },
        orderBy: { nextAttemptAt: 'asc' },
        take: BATCH,
      });
      for (const row of rows) {
        await this.attempt(tx, kind ? { ...row, kind } : row);
      }
      return rows.length;
    });
  }

  /** Purga las filas SENT y DEAD (de ambas colas) más viejas que la retención configurada. Devuelve cuántas borró. */
  async purgeOutbox(now: Date = new Date()): Promise<number> {
    const { outboxSentRetentionDays: sent, outboxDeadRetentionDays: dead } =
      this.config.integrations;
    return this.withLock(PURGE_LOCK, async (tx) => {
      let total = 0;
      for (const kind of ['AUDIT', 'EVENT'] as const) {
        for (const [status, days] of [
          ['SENT', sent],
          ['DEAD', dead],
        ] as const) {
          if (days <= 0) continue;
          const cutoff = new Date(now.getTime() - days * DAY_MS);
          total += (
            await box(tx, kind).deleteMany({ where: { status, createdAt: { lt: cutoff } } })
          ).count;
        }
      }
      return total;
    });
  }

  /** Avisa una sola vez al owner de cada actividad vencida sin completar. Devuelve cuántas notificó. */
  async scanOverdue(now: Date = new Date()): Promise<number> {
    if (this.config.integrations.events.adapter === 'none') return 0;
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
        await this.emit(null, {
          eventKey: 'crm.activity.overdue',
          resource: { type: 'activity', id: activity.id },
          context: activityContext(activity),
          // Un solo aviso por vencimiento: si cambia `dueAt`, `overdueNotifiedAt` se limpia y la clave cambia.
          dedupe: `${activity.id}:${activity.dueAt?.getTime() ?? 0}`,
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

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
