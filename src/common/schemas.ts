import { z } from 'zod';

/** Texto opcional: vacío o sólo espacios se interpreta como "sin valor" (null). */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();

export const uuid = z.uuid();
export const optionalUuid = z.uuid().nullable().optional();
export const version = z.number().int().min(1);
export const tagIds = z.array(z.uuid()).max(30).optional();
export const ownerId = z.string().trim().min(1).max(128);

export const COUNTRY = z
  .string()
  .trim()
  .length(2)
  .transform((value) => value.toUpperCase());

/** Normaliza booleanos de query string (`true`/`false`). */
export const queryBool = z.enum(['true', 'false']).transform((value) => value === 'true');
