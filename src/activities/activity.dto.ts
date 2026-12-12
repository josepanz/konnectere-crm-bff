import { z } from 'zod';
import { listQuery } from '../common/pagination.js';
import { optionalText, optionalUuid, ownerId, queryBool, version } from '../common/schemas.js';

const TYPES = ['CALL', 'MEETING', 'TASK', 'NOTE'] as const;

const fields = {
  type: z.enum(TYPES),
  subject: z.string().trim().min(1).max(200),
  notes: optionalText(4000),
  dueAt: z.iso
    .datetime({ offset: true })
    .transform((v) => new Date(v))
    .nullable()
    .optional(),
  companyId: optionalUuid,
  contactId: optionalUuid,
  dealId: optionalUuid,
  ownerId: ownerId.optional(),
};

export const createActivitySchema = z.object(fields).strict();
export const updateActivitySchema = z
  .object({
    ...fields,
    type: fields.type.optional(),
    subject: fields.subject.optional(),
    completed: z.boolean().optional(),
    version: version.optional(),
  })
  .strict();

const dateTime = z.iso.datetime({ offset: true }).transform((v) => new Date(v));

export const activityQuery = listQuery.extend({
  type: z.enum(TYPES).optional(),
  ownerId: z.string().max(128).optional(),
  companyId: z.uuid().optional(),
  contactId: z.uuid().optional(),
  dealId: z.uuid().optional(),
  completed: queryBool.optional(),
  /** Vencidas: `dueAt` anterior a ahora y sin completar. */
  overdue: queryBool.optional(),
  /** Rango de vencimiento (el cliente calcula "hoy" en su zona horaria). */
  dueFrom: dateTime.optional(),
  dueTo: dateTime.optional(),
  /** Incluye las actividades automáticas del sistema (por defecto sí). */
  system: queryBool.optional(),
});

export const timelineQuery = z.object({
  cursor: z.string().max(600).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type CreateActivity = z.infer<typeof createActivitySchema>;
export type UpdateActivity = z.infer<typeof updateActivitySchema>;
export type ActivityQuery = z.infer<typeof activityQuery>;
export type TimelineQuery = z.infer<typeof timelineQuery>;
