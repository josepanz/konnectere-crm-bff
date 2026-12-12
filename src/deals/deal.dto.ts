import { z } from 'zod';
import { listQuery } from '../common/pagination.js';
import { optionalUuid, ownerId, tagIds, version } from '../common/schemas.js';

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

/** Monto decimal con hasta 2 decimales; acepta número o string y lo normaliza a string. */
export const amountSchema = z
  .union([z.number(), z.string()])
  .transform((value) => (typeof value === 'number' ? value.toFixed(2) : value.trim()))
  .pipe(
    z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, 'monto inválido (hasta 16 enteros y 2 decimales)'),
  );

export const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((code) => CURRENCIES.has(code), 'moneda ISO 4217 inválida');

const date = z.iso.date().transform((value) => new Date(`${value}T00:00:00.000Z`));

const fields = {
  title: z.string().trim().min(1).max(200),
  amount: amountSchema,
  currency: currencySchema,
  pipelineId: z.uuid().optional(),
  stageId: z.uuid().optional(),
  probability: z.number().int().min(0).max(100).optional(),
  expectedCloseDate: date.nullable().optional(),
  companyId: optionalUuid,
  contactId: optionalUuid,
  ownerId: ownerId.optional(),
  tagIds,
};

export const createDealSchema = z
  .object({ ...fields, amount: fields.amount.default('0') })
  .strict();
export const updateDealSchema = z
  .object({
    title: fields.title.optional(),
    amount: fields.amount.optional(),
    currency: fields.currency.optional(),
    probability: fields.probability,
    expectedCloseDate: fields.expectedCloseDate,
    companyId: fields.companyId,
    contactId: fields.contactId,
    ownerId: fields.ownerId,
    tagIds,
    version: version.optional(),
  })
  .strict();

export const moveStageSchema = z
  .object({
    stageId: z.uuid(),
    probability: z.number().int().min(0).max(100).optional(),
    version: version.optional(),
  })
  .strict();

export const dealQuery = listQuery.extend({
  pipelineId: z.uuid().optional(),
  stageId: z.uuid().optional(),
  companyId: z.uuid().optional(),
  contactId: z.uuid().optional(),
  ownerId: z.string().max(128).optional(),
  currency: currencySchema.optional(),
  status: z.enum(['open', 'won', 'lost']).optional(),
  tagId: z.uuid().optional(),
});

export const boardQuery = z.object({
  pipelineId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  ownerId: z.string().max(128).optional(),
});

export type CreateDeal = z.infer<typeof createDealSchema>;
export type UpdateDeal = z.infer<typeof updateDealSchema>;
export type MoveStage = z.infer<typeof moveStageSchema>;
export type DealQuery = z.infer<typeof dealQuery>;
export type BoardQuery = z.infer<typeof boardQuery>;
