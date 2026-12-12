import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export type SortKind = 'string' | 'date' | 'number' | 'decimal';
export type SortDir = 'asc' | 'desc';

export interface SortSpec {
  field: string;
  dir: SortDir;
  kind: SortKind;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Parámetros comunes de listados: `cursor`, `limit`, `sort` (`campo` o `-campo`) y `q`. */
export const listQuery = z.object({
  cursor: z.string().max(600).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.string().max(40).optional(),
  q: z.string().trim().max(100).optional(),
});

/** Resuelve `sort` contra una lista blanca `campo -> tipo`. Lanza 400 si el campo no está permitido. */
export function parseSort(
  raw: string | undefined,
  allowed: Readonly<Record<string, SortKind>>,
  fallback: { field: string; dir: SortDir },
): SortSpec {
  const field = raw ? raw.replace(/^[-+]/, '') : fallback.field;
  const dir: SortDir = raw ? (raw.startsWith('-') ? 'desc' : 'asc') : fallback.dir;
  const kind = allowed[field];
  if (!kind) {
    throw new BadRequestException(`sort inválido; permitidos: ${Object.keys(allowed).join(', ')}`);
  }
  return { field, dir, kind };
}

interface CursorPayload {
  v: string | number;
  id: string;
}

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

export function decodeCursor(raw: string): CursorPayload {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'id' in parsed &&
      'v' in parsed &&
      typeof parsed.id === 'string' &&
      (typeof parsed.v === 'string' || typeof parsed.v === 'number')
    ) {
      return { v: parsed.v, id: parsed.id };
    }
  } catch {
    // cae al error de abajo
  }
  throw new BadRequestException('cursor inválido');
}

function toCursorValue(kind: SortKind, value: unknown): string | number {
  if (kind === 'date' && value instanceof Date) return value.toISOString();
  if (kind === 'number' && typeof value === 'number') return value;
  if (kind === 'string' && typeof value === 'string') return value;
  // Decimal de Prisma u otros: se serializan a texto.
  return String(value);
}

function fromCursorValue(kind: SortKind, value: string | number): string | number | Date {
  if (kind === 'date') {
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) throw new BadRequestException('cursor inválido');
    return date;
  }
  return value;
}

export interface FindArgs<W> {
  /** Condición de keyset a combinar (AND) con los filtros propios; `undefined` en la primera página. */
  after: W | undefined;
  orderBy: Record<string, SortDir>[];
  take: number;
}

/**
 * Paginación por cursor (keyset) estable: orden `(campo, id)`. Pide `limit + 1` filas para saber si hay más.
 * El campo de orden debe ser NOT NULL en la tabla.
 */
export async function paginate<T extends { id: string }, W>(options: {
  limit: number;
  cursor: string | undefined;
  sort: SortSpec;
  find: (args: FindArgs<W>) => Promise<T[]>;
}): Promise<Page<T>> {
  const { limit, cursor, sort, find } = options;
  let after: W | undefined;
  if (cursor) {
    const decoded = decodeCursor(cursor);
    const value = fromCursorValue(sort.kind, decoded.v);
    const op = sort.dir === 'desc' ? 'lt' : 'gt';
    // Prisma tipa `where` por modelo; el keyset es estructuralmente válido para cualquier modelo con `id`.
    after = {
      OR: [{ [sort.field]: { [op]: value } }, { [sort.field]: value, id: { [op]: decoded.id } }],
    } as unknown as W;
  }
  const rows = await find({
    after,
    orderBy: [{ [sort.field]: sort.dir }, { id: sort.dir }],
    take: limit + 1,
  });
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? encodeCursor({
          v: toCursorValue(sort.kind, (last as Record<string, unknown>)[sort.field]),
          id: last.id,
        })
      : null;
  return { items, nextCursor };
}
