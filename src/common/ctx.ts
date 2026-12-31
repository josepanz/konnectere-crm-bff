import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { extractSession, type RequestLike } from '@konnectere/bff-kit';
import type { Permission } from '@konnectere/contracts';

/** Contexto de la operación: quién la ejecuta y con qué `X-Request-Id`. */
export interface Ctx {
  userId: string;
  provider: string;
  requestId: string;
  /** Permisos de la sesión (alcance por dueño: `crm:<recurso>.read.all` / `write.all`). */
  permissions: readonly Permission[];
}

export function buildCtx(context: ExecutionContext): Ctx {
  const session = extractSession(context);
  const request = context.switchToHttp().getRequest<RequestLike>();
  return {
    userId: session.userId,
    provider: session.provider,
    requestId: request.requestId ?? 'unknown',
    permissions: session.permissions,
  };
}

/** Inyecta el `Ctx` (sesión + request id) en el handler. */
export const CurrentCtx = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  buildCtx(context),
);
