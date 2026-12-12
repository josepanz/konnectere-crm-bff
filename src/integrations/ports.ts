export type Severity = 'info' | 'success' | 'warning' | 'error';

/** Aviso a un usuario (se entrega al centro de notificaciones del servicio de contenido). */
export interface NotificationMessage {
  /** Destinatario: `userId` de la sesión. */
  userId: string;
  title: string;
  text: string;
  severity: Severity;
  link?: string;
  data?: Record<string, unknown>;
  /** Clave de idempotencia determinística (el mismo hecho nunca notifica dos veces). */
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

/** Puerto de notificaciones: lanza si la entrega falla (el reintento lo decide el outbox). */
export abstract class NotifierPort {
  abstract send(message: NotificationMessage): Promise<void>;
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
