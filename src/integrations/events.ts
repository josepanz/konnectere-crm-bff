import type { ContextField, EventDefinition } from './ports.js';

/**
 * Catálogo de eventos del CRM para el motor de reglas de content (prefijo `crm.`).
 *
 * Para sumar un evento nuevo: agregarlo acá (con su `contextSchema` y `sample`), armar su contexto con un builder de
 * `event-context.ts` y emitirlo con `IntegrationsService.emit(...)`. Ver docs/guide/implementacion.md.
 */
const owner: ContextField = {
  path: 'owner.id',
  type: 'id',
  label: 'Responsable',
  sample: 'u-1001',
};

const dealFields: ContextField[] = [
  { path: 'deal.name', type: 'string', label: 'Nombre del deal', sample: 'Renovación Acme' },
  { path: 'deal.stage', type: 'string', label: 'Etapa actual', sample: 'Negociación' },
  { path: 'deal.amount', type: 'number', label: 'Monto', sample: 12500 },
  { path: 'deal.currency', type: 'string', label: 'Moneda', sample: 'USD' },
  owner,
];

const activityFields: ContextField[] = [
  { path: 'activity.subject', type: 'string', label: 'Asunto', sample: 'Llamar al cliente' },
  { path: 'activity.type', type: 'string', label: 'Tipo (TASK, CALL, ...)', sample: 'CALL' },
  {
    path: 'activity.dueAt',
    type: 'date',
    label: 'Vencimiento',
    sample: '2026-12-20T15:00:00.000Z',
  },
  owner,
];

const base = { category: 'crm', mandatory: false, defaultChannels: ['inbox'] };

export const CRM_EVENTS: readonly EventDefinition[] = [
  {
    ...base,
    key: 'crm.deal.created',
    name: 'Deal creado',
    description: 'Se creó un deal.',
    severity: 'info',
    resourceType: 'deal',
    contextSchema: dealFields,
  },
  {
    ...base,
    key: 'crm.deal.assigned',
    name: 'Deal asignado',
    description: 'Se asignó un deal a una persona (al crearlo o al cambiar su responsable).',
    severity: 'info',
    resourceType: 'deal',
    contextSchema: [
      { path: 'assignee.id', type: 'id', label: 'Persona asignada', sample: 'u-1001' },
      { path: 'previousOwner.id', type: 'id', label: 'Responsable anterior', sample: 'u-1002' },
      ...dealFields,
    ],
  },
  {
    ...base,
    key: 'crm.deal.stage_changed',
    name: 'Deal cambió de etapa',
    description: 'Un deal se movió a otra etapa del pipeline.',
    severity: 'info',
    resourceType: 'deal',
    contextSchema: [
      {
        path: 'changes.stage.before',
        type: 'string',
        label: 'Etapa anterior',
        sample: 'Propuesta',
      },
      { path: 'changes.stage.after', type: 'string', label: 'Etapa nueva', sample: 'Negociación' },
      ...dealFields,
    ],
  },
  {
    ...base,
    key: 'crm.deal.won',
    name: 'Deal ganado',
    description: 'Un deal se movió a una etapa de cierre ganado.',
    severity: 'success',
    resourceType: 'deal',
    contextSchema: [
      { path: 'deal.closedAt', type: 'date', label: 'Cierre', sample: '2026-12-20T15:00:00.000Z' },
      ...dealFields,
    ],
  },
  {
    ...base,
    key: 'crm.deal.lost',
    name: 'Deal perdido',
    description: 'Un deal se movió a una etapa de cierre perdido.',
    severity: 'warning',
    resourceType: 'deal',
    contextSchema: [
      { path: 'deal.closedAt', type: 'date', label: 'Cierre', sample: '2026-12-20T15:00:00.000Z' },
      ...dealFields,
    ],
  },
  {
    ...base,
    key: 'crm.activity.assigned',
    name: 'Actividad asignada',
    description: 'Se asignó una actividad a una persona (al crearla o al cambiar su responsable).',
    severity: 'info',
    resourceType: 'activity',
    contextSchema: [
      { path: 'assignee.id', type: 'id', label: 'Persona asignada', sample: 'u-1001' },
      ...activityFields,
    ],
  },
  {
    ...base,
    key: 'crm.activity.overdue',
    name: 'Actividad vencida',
    description: 'Una actividad venció sin completarse (se emite una sola vez por vencimiento).',
    severity: 'warning',
    resourceType: 'activity',
    contextSchema: activityFields,
  },
  {
    ...base,
    key: 'crm.contact.created',
    name: 'Contacto creado',
    description: 'Se creó un contacto.',
    severity: 'info',
    resourceType: 'contact',
    contextSchema: [
      { path: 'contact.name', type: 'string', label: 'Nombre', sample: 'Ana Pérez' },
      { path: 'contact.jobTitle', type: 'string', label: 'Cargo', sample: 'Compras' },
      owner,
    ],
  },
];
