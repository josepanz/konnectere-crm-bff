import { z } from 'zod';
import { version } from '../common/schemas.js';

const KINDS = ['OPEN', 'WON', 'LOST'] as const;

const stageFields = {
  name: z.string().trim().min(1).max(80),
  defaultProbability: z.number().int().min(0).max(100),
  kind: z.enum(KINDS),
};

export const stageInputSchema = z.object(stageFields).strict();
export const createStageSchema = z
  .object({
    ...stageFields,
    defaultProbability: stageFields.defaultProbability.default(0),
    kind: stageFields.kind.default('OPEN'),
  })
  .strict();
export const updateStageSchema = z
  .object({
    name: stageFields.name.optional(),
    defaultProbability: stageFields.defaultProbability.optional(),
    kind: stageFields.kind.optional(),
    version: version.optional(),
  })
  .strict();

export const createPipelineSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    isDefault: z.boolean().optional(),
    stages: z.array(stageInputSchema).min(1).max(30).optional(),
  })
  .strict();

export const updatePipelineSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    isDefault: z.boolean().optional(),
    version: version.optional(),
  })
  .strict();

export const reorderSchema = z.object({ stageIds: z.array(z.uuid()).min(1).max(30) }).strict();

export type StageInput = z.infer<typeof stageInputSchema>;
export type CreateStage = z.infer<typeof createStageSchema>;
export type UpdateStage = z.infer<typeof updateStageSchema>;
export type CreatePipeline = z.infer<typeof createPipelineSchema>;
export type UpdatePipeline = z.infer<typeof updatePipelineSchema>;

/** Etapas con las que nace un pipeline si no se indican. */
export const DEFAULT_STAGES: StageInput[] = [
  { name: 'Prospecto', defaultProbability: 10, kind: 'OPEN' },
  { name: 'Calificado', defaultProbability: 30, kind: 'OPEN' },
  { name: 'Propuesta', defaultProbability: 60, kind: 'OPEN' },
  { name: 'Negociación', defaultProbability: 80, kind: 'OPEN' },
  { name: 'Ganado', defaultProbability: 100, kind: 'WON' },
  { name: 'Perdido', defaultProbability: 0, kind: 'LOST' },
];
