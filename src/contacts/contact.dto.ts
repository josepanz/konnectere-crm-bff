import { z } from 'zod';
import { listQuery } from '../common/pagination.js';
import { optionalText, optionalUuid, ownerId, tagIds, version } from '../common/schemas.js';

export const emailSchema = z.string().trim().toLowerCase().max(320).pipe(z.email());

const fields = {
  name: z.string().trim().min(1).max(200),
  email: emailSchema.nullable().optional(),
  phone: optionalText(40),
  jobTitle: optionalText(120),
  companyId: optionalUuid,
  ownerId: ownerId.optional(),
  tagIds,
};

export const createContactSchema = z.object(fields).strict();
export const updateContactSchema = z
  .object({ ...fields, name: fields.name.optional(), version: version.optional() })
  .strict();

export const contactQuery = listQuery.extend({
  ownerId: z.string().max(128).optional(),
  companyId: z.uuid().optional(),
  tagId: z.uuid().optional(),
});

/** Fila del CSV de importación (encabezados: name,email,phone,jobTitle,company,tags). */
export const importRowSchema = z.object({
  name: z.string().trim().min(1, 'name es obligatorio').max(200),
  email: emailSchema,
  phone: z
    .string()
    .trim()
    .max(40)
    .transform((value) => value || null)
    .optional(),
  jobTitle: z
    .string()
    .trim()
    .max(120)
    .transform((value) => value || null)
    .optional(),
  company: z.string().trim().max(200).optional(),
  tags: z.string().trim().max(500).optional(),
});

export type CreateContact = z.infer<typeof createContactSchema>;
export type UpdateContact = z.infer<typeof updateContactSchema>;
export type ContactQuery = z.infer<typeof contactQuery>;
export type ImportRow = z.infer<typeof importRowSchema>;
