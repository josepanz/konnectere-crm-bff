import { ForbiddenException } from '@nestjs/common';
import { hasPermission, type Permission } from '@konnectere/contracts';
import type { Ctx } from './ctx.js';

/** Recursos con dueño (`ownerId`). */
export type OwnedResource = 'companies' | 'contacts' | 'deals' | 'activities';

/**
 * Alcance por dueño (BOLA). Sin `crm:<recurso>.read.all` un usuario solo lee sus registros; sin
 * `crm:<recurso>.write.all` solo modifica o asigna los suyos. `undefined` = sin restricción.
 */
export interface OwnerScope {
  userId: string;
  read: string | undefined;
  write: string | undefined;
  resource: OwnedResource;
}

export function ownerScope(ctx: Ctx, resource: OwnedResource): OwnerScope {
  const all = (action: 'read' | 'write'): boolean =>
    hasPermission(ctx.permissions, `crm:${resource}.${action}.all` as Permission);
  return {
    userId: ctx.userId,
    read: all('read') ? undefined : ctx.userId,
    write: all('write') ? undefined : ctx.userId,
    resource,
  };
}

/** Filtro `where` por dueño (`{}` si el alcance es global). */
export function ownedBy(owner: string | undefined): { ownerId?: string } {
  return owner ? { ownerId: owner } : {};
}

/** Filtro del listado: sin lectura global se fuerza el usuario de la sesión e ignora `ownerId` del query. */
export function listOwner(scope: OwnerScope, requested: string | undefined): { ownerId?: string } {
  if (scope.read) return { ownerId: scope.read };
  return requested ? { ownerId: requested } : {};
}

/** Asignar (crear o reasignar) a otro usuario exige escritura global. */
export function assertAssignable(scope: OwnerScope, ownerId: string | undefined): void {
  if (ownerId && scope.write && ownerId !== scope.userId) {
    throw new ForbiddenException(`Asignar a otro usuario requiere crm:${scope.resource}.write.all`);
  }
}
