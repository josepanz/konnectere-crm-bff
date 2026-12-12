import { ConflictException, HttpException, NotFoundException } from '@nestjs/common';

/** 409: el registro cambió desde que el cliente lo leyó (concurrencia optimista). */
export class VersionConflictException extends ConflictException {
  constructor(entity: string) {
    super(`El ${entity} fue modificado por otro usuario; recargue y reintente`);
  }
}

/** 428: falta la versión esperada (`If-Match` o campo `version`). */
export class PreconditionRequiredException extends HttpException {
  constructor() {
    super('Falta la versión esperada: enviar `If-Match` o el campo `version`', 428);
  }
}

/** Resuelve un `updateMany` sin filas: 404 si el registro no existe/está borrado, 409 si cambió la versión. */
export function conflictOrNotFound(
  entity: string,
  current: { version: number } | null | undefined,
): HttpException {
  return current
    ? new VersionConflictException(entity)
    : new NotFoundException(`${entity} no encontrado`);
}
