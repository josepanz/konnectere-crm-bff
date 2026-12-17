import { Logger } from '@nestjs/common';
import {
  AuditPort,
  DeliveryError,
  EventsPort,
  type AuditEvent,
  type EventDefinition,
  type EventEmission,
  type LegacyNotification,
} from './ports.js';
import type { HttpTarget } from '../config/app-config.js';

export type FetchLike = typeof fetch;

export class NullEvents extends EventsPort {
  async declare(): Promise<void> {}
  async emit(): Promise<void> {}
  async sendLegacyNotification(): Promise<void> {
    // Sin destino configurado no se puede entregar: la fila se descarta en lugar de marcarse como enviada.
    throw new DeliveryError('eventos de content desactivados', true);
  }
}

export class NullAudit extends AuditPort {
  async record(): Promise<void> {}
}

export class LogEvents extends EventsPort {
  private readonly logger = new Logger('Events');
  async declare(events: readonly EventDefinition[]): Promise<void> {
    this.logger.log(`eventos declarados: ${events.map((e) => e.key).join(', ')}`);
  }
  async emit(emission: EventEmission): Promise<void> {
    this.logger.log(`evento ${emission.eventKey} (${emission.key})`);
  }
  async sendLegacyNotification(message: LegacyNotification): Promise<void> {
    this.logger.log(`notificación histórica -> ${message.userId}: ${message.title}`);
  }
}

export class LogAudit extends AuditPort {
  private readonly logger = new Logger('Audit');
  async record(event: AuditEvent): Promise<void> {
    this.logger.log(
      `auditoría ${event.action} ${event.resource.type}:${event.resource.id} por ${event.actor.userId}`,
    );
  }
}

/**
 * Un 401/403/404 casi siempre es de configuración (URL, ruta o API key mal puestas) y se corrige sin perder el evento:
 * se reintenta con backoff hasta `OUTBOX_MAX_ATTEMPTS` en lugar de descartarlo al primer intento.
 */
const RETRYABLE_CLIENT_ERRORS: readonly number[] = [401, 403, 404, 408, 429];

/** POST/PUT JSON M2M con `X-Api-Key` e `Idempotency-Key`. 5xx/red/401/403/404/408/429 reintentables; el resto de 4xx permanente. */
async function postJson(
  endpoint: { fetchFn: FetchLike; target: HttpTarget; timeoutMs: number },
  headers: Record<string, string>,
  body: unknown,
  method: 'POST' | 'PUT' = 'POST',
): Promise<void> {
  const { fetchFn, target, timeoutMs } = endpoint;
  let response: Response;
  try {
    response = await fetchFn(target.url, {
      method,
      headers: { 'content-type': 'application/json', 'x-api-key': target.apiKey, ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new DeliveryError(error instanceof Error ? error.message : 'error de red', false);
  }
  if (response.ok) return;
  const permanent =
    response.status >= 400 &&
    response.status < 500 &&
    !RETRYABLE_CLIENT_ERRORS.includes(response.status);
  throw new DeliveryError(`HTTP ${response.status}`, permanent);
}

/** Adaptador al motor de reglas de content: `PUT /internal/events/definitions` y `POST /internal/events/emit`. */
export class HttpEvents extends EventsPort {
  constructor(
    private readonly target: HttpTarget,
    private readonly timeoutMs: number,
    private readonly fetchFn: FetchLike = fetch,
  ) {
    super();
  }

  declare(events: readonly EventDefinition[]): Promise<void> {
    return postJson(
      {
        fetchFn: this.fetchFn,
        target: { ...this.target, url: `${this.target.url}/internal/events/definitions` },
        timeoutMs: this.timeoutMs,
      },
      { 'x-source-service': 'crm' },
      { events },
      'PUT',
    );
  }

  /** @deprecated Mismo cuerpo que enviaban las versiones anteriores a `/internal/messages` (canal `inbox`). */
  sendLegacyNotification(message: LegacyNotification): Promise<void> {
    return postJson(
      {
        fetchFn: this.fetchFn,
        target: { ...this.target, url: `${this.target.url}/internal/messages` },
        timeoutMs: this.timeoutMs,
      },
      {
        'idempotency-key': message.key,
        'x-source-service': 'crm',
        'x-user-reference': message.userId,
        ...(message.requestId ? { 'x-request-id': message.requestId } : {}),
      },
      {
        channel: 'inbox',
        userIds: [message.userId],
        subject: message.title,
        text: message.text,
        category: 'crm',
        severity: message.severity,
        ...(message.link ? { link: message.link } : {}),
        ...(message.data ? { data: message.data } : {}),
      },
    );
  }

  emit(emission: EventEmission): Promise<void> {
    const { key, requestId, ...body } = emission;
    return postJson(
      {
        fetchFn: this.fetchFn,
        target: { ...this.target, url: `${this.target.url}/internal/events/emit` },
        timeoutMs: this.timeoutMs,
      },
      {
        'idempotency-key': key,
        'x-source-service': 'crm',
        ...(requestId ? { 'x-request-id': requestId } : {}),
      },
      body,
    );
  }
}

/** Adaptador a `POST /internal/audit-events` del servicio de administración. */
export class HttpAudit extends AuditPort {
  constructor(
    private readonly target: HttpTarget,
    private readonly timeoutMs: number,
    private readonly fetchFn: FetchLike = fetch,
  ) {
    super();
  }

  record(event: AuditEvent, idempotencyKey: string): Promise<void> {
    return postJson(
      { fetchFn: this.fetchFn, target: this.target, timeoutMs: this.timeoutMs },
      {
        'idempotency-key': idempotencyKey,
        'x-source-service': 'crm',
        'x-request-id': event.requestId,
      },
      event,
    );
  }
}
