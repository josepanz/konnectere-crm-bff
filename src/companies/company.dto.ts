import { z } from 'zod';
import { COUNTRY, optionalText, ownerId, tagIds, version } from '../common/schemas.js';
import { listQuery } from '../common/pagination.js';

const SIZES = ['MICRO', 'SMALL', 'MEDIUM', 'LARGE', 'ENTERPRISE'] as const;

const fields = {
  name: z.string().trim().min(1).max(200),
  taxId: optionalText(50),
  industry: optionalText(100),
  size: z.enum(SIZES).nullable().optional(),
  website: z
    .url({ protocol: /^https?$/ })
    .max(300)
    .nullable()
    .optional(),
  address: optionalText(300),
  city: optionalText(100),
  country: COUNTRY.nullable().optional(),
  ownerId: ownerId.optional(),
  tagIds,
};

export const createCompanySchema = z.object(fields).strict();
export const updateCompanySchema = z
  .object({ ...fields, name: fields.name.optional(), version: version.optional() })
  .strict();

export const companyQuery = listQuery.extend({
  ownerId: z.string().max(128).optional(),
  industry: z.string().max(100).optional(),
  size: z.enum(SIZES).optional(),
  tagId: z.uuid().optional(),
});

export type CreateCompany = z.infer<typeof createCompanySchema>;
export type UpdateCompany = z.infer<typeof updateCompanySchema>;
export type CompanyQuery = z.infer<typeof companyQuery>;
