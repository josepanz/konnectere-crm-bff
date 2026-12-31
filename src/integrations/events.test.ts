import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/app-config.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { activityContext, contactContext, dealContext } from './event-context.js';
import { CRM_EVENTS } from './events.js';
import { IntegrationsService } from './integrations.service.js';
import {
  DeliveryError,
  type AuditPort,
  type EventDefinition,
  type EventEmission,
  type EventsPort,
} from './ports.js';

const config = (adapter: 'none' | 'log' | 'http') =>
  ({
    integrations: {
      events: { adapter },
      audit: { adapter: 'none' },
      outboxMaxAttempts: 3,
    },
  }) as unknown as AppConfig;

function service(adapter: 'none' | 'log' | 'http', events: Partial<EventsPort>) {
  return new IntegrationsService(
    {} as PrismaService,
    config(adapter),
    events as EventsPort,
    {} as AuditPort,
  );
}

describe('catálogo de eventos crm.*', () => {
  it('claves únicas con prefijo crm., schema completo con sample y rutas únicas', () => {
    const keys = CRM_EVENTS.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(
      expect.arrayContaining([
        'crm.deal.created',
        'crm.deal.assigned',
        'crm.deal.stage_changed',
        'crm.deal.won',
        'crm.deal.lost',
        'crm.activity.assigned',
        'crm.activity.overdue',
        'crm.contact.created',
      ]),
    );
    for (const event of CRM_EVENTS) {
      expect(event.key.startsWith('crm.')).toBe(true);
      expect(event.contextSchema.length).toBeGreaterThan(0);
      const paths = event.contextSchema.map((f) => f.path);
      expect(new Set(paths).size).toBe(paths.length);
      for (const field of event.contextSchema) {
        expect(field.label).not.toBe('');
        expect(field.sample).not.toBeUndefined();
      }
      expect(event.defaultChannels).toEqual(['inbox']);
    }
  });

  it('deal.assigned expone assignee.id, owner.id y los datos del deal', () => {
    const def = CRM_EVENTS.find((e) => e.key === 'crm.deal.assigned') as EventDefinition;
    const paths = def.contextSchema.map((f) => f.path);
    expect(paths).toEqual(
      expect.arrayContaining(['assignee.id', 'owner.id', 'deal.name', 'deal.stage', 'deal.amount']),
    );
    const stage = CRM_EVENTS.find((e) => e.key === 'crm.deal.stage_changed') as EventDefinition;
    expect(stage.contextSchema.map((f) => f.path)).toEqual(
      expect.arrayContaining(['changes.stage.before', 'changes.stage.after']),
    );
  });
});

describe('builders de contexto', () => {
  it('deal: monto numérico, etapa por nombre y sin PII', () => {
    expect(
      dealContext({
        title: 'Acme',
        amount: '1250.50',
        currency: 'USD',
        ownerId: 'u1',
        stage: { name: 'Propuesta' },
      }),
    ).toEqual({
      deal: { name: 'Acme', stage: 'Propuesta', amount: 1250.5, currency: 'USD' },
      owner: { id: 'u1' },
    });
  });

  it('activity y contact omiten los campos vacíos', () => {
    expect(activityContext({ subject: 'S', type: 'TASK', dueAt: null, ownerId: 'u1' })).toEqual({
      activity: { subject: 'S', type: 'TASK' },
      owner: { id: 'u1' },
    });
    expect(
      activityContext({
        subject: 'S',
        type: 'CALL',
        dueAt: new Date('2026-12-20T10:00:00Z'),
        ownerId: 'u1',
      }).activity,
    ).toMatchObject({ dueAt: '2026-12-20T10:00:00.000Z' });
    expect(contactContext({ name: 'Ana', jobTitle: null, ownerId: 'u1' })).toEqual({
      contact: { name: 'Ana' },
      owner: { id: 'u1' },
    });
  });
});

describe('IntegrationsService.emit (adaptador log)', () => {
  it('arma la emisión con actor, recurso y clave <evento>:<dedupe>', async () => {
    const emit = vi.fn(async (_e: EventEmission) => {});
    await service('log', { emit }).emit(
      { userId: 'boss', provider: 'p', requestId: 'req-1', permissions: [] },
      {
        eventKey: 'crm.deal.assigned',
        resource: { type: 'deal', id: '77' },
        context: { assignee: { id: 'ana' } },
        dedupe: '77:2',
      },
    );
    expect(emit).toHaveBeenCalledOnce();
    const sent = emit.mock.calls[0]?.[0] as EventEmission;
    expect(sent).toMatchObject({
      eventKey: 'crm.deal.assigned',
      actor: { id: 'boss' },
      resource: { type: 'deal', id: '77' },
      key: 'crm.deal.assigned:77:2',
      requestId: 'req-1',
    });
    expect(Number.isNaN(Date.parse(sent.occurredAt))).toBe(false);
  });

  it('sin ctx no hay actor; con adaptador none no emite; nunca lanza', async () => {
    const emit = vi.fn(async (_e: EventEmission) => {
      throw new Error('boom');
    });
    const input = {
      eventKey: 'crm.activity.overdue',
      resource: { type: 'activity', id: 'a' },
      context: {},
      dedupe: 'a:1',
    };
    await service('log', { emit }).emit(null, input);
    expect(emit.mock.calls[0]?.[0]).not.toHaveProperty('actor');
    emit.mockClear();
    await service('none', { emit }).emit(null, input);
    expect(emit).not.toHaveBeenCalled();
  });

  it('la clave se acota a 128 caracteres', async () => {
    const emit = vi.fn(async (_e: EventEmission) => {});
    await service('log', { emit }).emit(null, {
      eventKey: 'crm.deal.created',
      resource: { type: 'deal', id: 'x' },
      context: {},
      dedupe: 'x'.repeat(300),
    });
    expect((emit.mock.calls[0]?.[0] as EventEmission).key).toHaveLength(128);
  });
});

describe('IntegrationsService.declareEvents', () => {
  const fast = { delayMs: () => 0 };

  it('declara el catálogo completo', async () => {
    const declare = vi.fn(async (_e: readonly EventDefinition[]) => {});
    expect(await service('http', { declare }).declareEvents(fast)).toBe(true);
    expect(declare).toHaveBeenCalledWith(CRM_EVENTS);
  });

  it('reintenta errores transitorios hasta lograrlo', async () => {
    const declare = vi
      .fn<(e: readonly EventDefinition[]) => Promise<void>>()
      .mockRejectedValueOnce(new DeliveryError('HTTP 503', false))
      .mockRejectedValueOnce(new DeliveryError('red', false))
      .mockResolvedValue(undefined);
    expect(await service('http', { declare }).declareEvents(fast)).toBe(true);
    expect(declare).toHaveBeenCalledTimes(3);
  });

  it('se rinde tras maxAttempts y no reintenta un rechazo permanente', async () => {
    const down = vi.fn(async () => {
      throw new DeliveryError('HTTP 503', false);
    });
    expect(
      await service('http', { declare: down }).declareEvents({ ...fast, maxAttempts: 3 }),
    ).toBe(false);
    expect(down).toHaveBeenCalledTimes(3);
    const rejected = vi.fn(async () => {
      throw new DeliveryError('HTTP 422', true);
    });
    expect(await service('http', { declare: rejected }).declareEvents(fast)).toBe(false);
    expect(rejected).toHaveBeenCalledOnce();
  });

  it('con adaptador none no hace nada y respeta el aborto', async () => {
    const declare = vi.fn(async () => {});
    expect(await service('none', { declare }).declareEvents(fast)).toBe(false);
    const controller = new AbortController();
    controller.abort();
    expect(await service('http', { declare }).declareEvents({ signal: controller.signal })).toBe(
      false,
    );
    expect(declare).not.toHaveBeenCalled();
  });
});
