import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { extractSession, type RequestLike } from '@konnectere/bff-kit';

/** Contexto de la operación: quién la ejecuta y con qué `X-Request-Id`. */
export interface Ctx {
  userId: string;
  provider: string;
  requestId: string;
}

export function buildCtx(context: ExecutionContext): Ctx {
  const session = extractSession(context);
  const request = context.switchToHttp().getRequest<RequestLike>();
  return {
    userId: session.userId,
    provider: session.provider,
    requestId: request.requestId ?? 'unknown',
  };
}

/** Inyecta el `Ctx` (sesión + request id) en el handler. */
export const CurrentCtx = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  buildCtx(context),
);
