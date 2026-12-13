import { Injectable, type ExecutionContext } from '@nestjs/common';
import { CsrfGuard } from '@konnectere/bff-kit';

const INTERNAL = /\/internal(\/|$)/;

/**
 * `CsrfGuard` para el resto de la API; las rutas `/internal/*` son M2M (`X-Api-Key` con `ServiceAuthGuard` en su
 * controlador, sin cookies de sesión): no pueden aportar el token CSRF y no están expuestas a CSRF. Sin esta
 * excepción, `POST /internal/data-audit/verify` respondería 403 detrás del `CsrfGuard` global.
 */
@Injectable()
export class CsrfGuardExceptInternal extends CsrfGuard {
  override canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ url?: string }>();
    const path = (request.url ?? '').split('?')[0] ?? '';
    return INTERNAL.test(path) ? true : super.canActivate(context);
  }
}
