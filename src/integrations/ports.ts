/** Campo del contexto de un evento (lo usa content-web para armar reglas y la vista previa). */
export interface ContextField {
  path: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'id' | 'id[]';
  label: string;
  sample?: string | number | boolean;
}

/** Evento del catálogo que el CRM declara en content (`PUT /internal/events/definitions`). */
export interface EventDefinition {
  key: string;
  name: string;
  description: string;
  category: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  mandatory: boolean;
  defaultChannels: string[];
  resourceType: string;
  contextSchema: ContextField[];
}

/** Emisión de un hecho de negocio (`POST /internal/events/emit`). El CRM sólo manda contexto: content decide a quién. */
export interface EventEmission {
  eventKey: string;
  actor?: { id: string; display?: string };
  resource?: { type: string; id: string };
  context: Record<string, unknown>;
  /** ISO 8601. */
  occurredAt: string;
  /** Clave de idempotencia estable por hecho de negocio (el mismo hecho nunca avisa dos veces). */
  key: string;
  requestId?: string;
}

/**
 * DEPRECADO. Aviso directo a `POST /internal/messages` tal como lo encolaban las versiones anteriores del CRM.
 * Sólo se usa para drenar filas `NOTIFICATION` que hayan quedado pendientes en `outbox_event` al desplegar.
 */
export interface LegacyNotification {
  userId: string;
  title: string;
  text: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  link?: string;
  data?: Record<string, unknown>;
  key: string;
  requestId?: string;
}

/** Evento de auditoría para el servicio de administración. */
export interface AuditEvent {
  actor: { userId: string; provider: string };
  action: string;
  resource: { type: string; id: string };
  module: 'crm';
  outcome: 'success' | 'failure';
  metadata?: Record<string, unknown>;
  requestId: string;
  /** ISO 8601. */
  occurredAt: string;
}

/** Puerto hacia el motor de reglas de content: lanza si la entrega falla (el reintento lo decide el outbox). */
export abstract class EventsPort {
  abstract declare(events: readonly EventDefinition[]): Promise<void>;
  abstract emit(emission: EventEmission): Promise<void>;
  /** @deprecated Sólo drena filas históricas `NOTIFICATION`; se retira cuando no queden pendientes. */
  abstract sendLegacyNotification(message: LegacyNotification): Promise<void>;
}

/** Puerto de auditoría: lanza si la entrega falla. */
export abstract class AuditPort {
  abstract record(event: AuditEvent, idempotencyKey: string): Promise<void>;
}

/** Error de entrega: `permanent` = no tiene sentido reintentar (4xx de contrato). */
export class DeliveryError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
  ) {
    super(message);
    this.name = 'DeliveryError';
  }
}
