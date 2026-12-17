import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IntegrationsService } from '../../src/integrations/integrations.service.js';
import { ALL_PERMISSIONS, boot, type Harness, type TestUser } from '../support/harness.js';

interface Received {
  url: string;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown>;
}

let server: Server;
let status = 503;
let received: Received[] = [];
let base = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      received.push({
        url: req.url ?? '',
        headers: req.headers,
        body: JSON.parse(raw || '{}') as Record<string, unknown>,
      });
      res.statusCode = status;
      res.end('{}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  received = [];
  status = 503;
});

const EMIT = '/internal/events/emit';

/** Lo recibido en `emit`, opcionalmente filtrado por clave de evento. */
function emitted(eventKey?: string): Received[] {
  return received.filter(
    (r) => r.url.endsWith(EMIT) && (!eventKey || r.body.eventKey === eventKey),
  );
}

const CONTENT_ENV = (): Record<string, string> => ({
  NOTIFIER_ADAPTER: 'http',
  NOTIFIER_URL: `${base}/api/content/v1/internal/messages`,
  NOTIFIER_API_KEY: 'k-notifier',
});

async function app(env: Record<string, string>): Promise<{ h: Harness; admin: TestUser }> {
  const h = await boot(env);
  await h.reset();
  return { h, admin: h.user('admin', ALL_PERMISSIONS) };
}

describe('adaptadores HTTP, outbox y tolerancia a fallos', () => {
  it('destino caído (503): la operación de negocio igual responde 2xx; el outbox reintenta y entrega con idempotencia', async () => {
    const { h, admin } = await app({
      ...CONTENT_ENV(),
      AUDIT_ADAPTER: 'http',
      AUDIT_URL: `${base}/api/admin/v1/internal/audit-events`,
      AUDIT_API_KEY: 'k-audit',
    });
    try {
      const a = h.as(admin);
      await a.post('/pipelines').send({ name: 'P' }).expect(201);
      // Asignar a otro usuario dispara notificación + auditoría.
      const deal = await a
        .post('/deals')
        .send({ title: 'Asignado', currency: 'USD', ownerId: 'user-otro' })
        .expect(201);
      const integrations = h.app.get(IntegrationsService);
      await integrations.flush();
      expect(received.length).toBeGreaterThanOrEqual(2);
      const pending = await h.prisma.outboxEvent.findMany({ where: { status: 'PENDING' } });
      const pendingEvents = await h.prisma.eventOutbox.findMany({ where: { status: 'PENDING' } });
      // Los eventos van a su propia tabla: una réplica anterior (que sólo lee `outbox_event`) nunca los toma.
      expect(pending.length).toBeGreaterThanOrEqual(1);
      expect(pendingEvents.length).toBeGreaterThanOrEqual(2);
      expect(pending.every((p) => p.kind === 'AUDIT')).toBe(true);
      expect(
        [...pending, ...pendingEvents].every((p) => p.attempts === 1 && p.lastError === 'HTTP 503'),
      ).toBe(true);

      // El destino vuelve: el worker reintenta lo vencido.
      status = 201;
      received = [];
      const later = new Date(Date.now() + 3_600_000);
      const audits = await integrations.processOutbox(later);
      const events = await integrations.processEventOutbox(later);
      expect(audits).toBeGreaterThanOrEqual(1);
      expect(events).toBeGreaterThanOrEqual(2);
      expect(await h.prisma.outboxEvent.count({ where: { status: 'SENT' } })).toBe(audits);
      expect(await h.prisma.eventOutbox.count({ where: { status: 'SENT' } })).toBe(events);

      const [note] = emitted('crm.deal.assigned');
      expect(note?.url).toBe('/api/content/v1/internal/events/emit');
      expect(note?.headers['x-api-key']).toBe('k-notifier');
      expect(note?.headers['idempotency-key']).toBe(`crm.deal.assigned:${deal.body.id}:1`);
      // El CRM sólo manda contexto: nada de destinatarios (userIds) ni texto.
      expect(note?.body).toMatchObject({
        eventKey: 'crm.deal.assigned',
        actor: { id: 'user-admin' },
        resource: { type: 'deal', id: deal.body.id },
        context: {
          assignee: { id: 'user-otro' },
          owner: { id: 'user-otro' },
          deal: { name: 'Asignado', stage: expect.any(String), amount: 0, currency: 'USD' },
        },
      });
      expect(note?.body).not.toHaveProperty('userIds');
      expect(emitted('crm.deal.created')).toHaveLength(1);
      const audit = received.find(
        (r) =>
          r.url.includes('/audit-events') && (r.body.resource as { type: string }).type === 'deal',
      );
      expect(audit?.headers['x-api-key']).toBe('k-audit');
      expect(audit?.headers['idempotency-key']).toMatch(/^crm-audit-/);
      expect(audit?.body).toMatchObject({
        actor: { userId: 'user-admin', provider: 'test' },
        module: 'crm',
        outcome: 'success',
        resource: { type: 'deal' },
      });
      expect(typeof audit?.body.requestId).toBe('string');
      expect(typeof audit?.body.occurredAt).toBe('string');
    } finally {
      await h.close();
    }
  });

  it('4xx de contrato: se descarta (DEAD) sin reintentos infinitos; destino inalcanzable no rompe nada', async () => {
    status = 400;
    const { h, admin } = await app({
      AUDIT_ADAPTER: 'http',
      AUDIT_URL: `${base}/audit`,
      AUDIT_API_KEY: 'k',
    });
    try {
      await h.as(admin).post('/companies').send({ name: 'Acme' }).expect(201);
      await h.app.get(IntegrationsService).flush();
      expect(await h.prisma.outboxEvent.count({ where: { status: 'DEAD' } })).toBe(1);
    } finally {
      await h.close();
    }
    const down = await app({
      AUDIT_ADAPTER: 'http',
      AUDIT_URL: 'http://127.0.0.1:1/audit',
      AUDIT_API_KEY: 'k',
      INTEGRATION_TIMEOUT_MS: '500',
      OUTBOX_MAX_ATTEMPTS: '1',
    });
    try {
      await down.h.as(down.admin).post('/companies').send({ name: 'Acme' }).expect(201);
      await down.h.app.get(IntegrationsService).flush();
      const row = await down.h.prisma.outboxEvent.findFirstOrThrow();
      expect(row.status).toBe('DEAD');
    } finally {
      await down.h.close();
    }
  });

  it('404 (URL mal configurada) se reintenta con backoff y no se descarta al primer intento', async () => {
    status = 404;
    const { h, admin } = await app({
      AUDIT_ADAPTER: 'http',
      AUDIT_URL: `${base}/ruta-equivocada`,
      AUDIT_API_KEY: 'k',
      OUTBOX_MAX_ATTEMPTS: '3',
      OUTBOX_POLL_SECONDS: '0',
    });
    try {
      await h.as(admin).post('/companies').send({ name: 'Acme' }).expect(201);
      const service = h.app.get(IntegrationsService);
      await service.flush();
      const row = await h.prisma.outboxEvent.findFirstOrThrow();
      expect(row).toMatchObject({ status: 'PENDING', attempts: 1 });
      // Se corrige la URL del lado del destino: el evento pendiente se entrega.
      status = 200;
      await service.processOutbox(new Date(Date.now() + 3_600_000));
      expect((await h.prisma.outboxEvent.findFirstOrThrow()).status).toBe('SENT');
    } finally {
      await h.close();
    }
  });

  it('purga programada del outbox: SENT y DEAD viejos se borran, lo reciente y PENDING no', async () => {
    const { h } = await app({
      OUTBOX_SENT_RETENTION_DAYS: '7',
      OUTBOX_DEAD_RETENTION_DAYS: '30',
    });
    try {
      const old = new Date(Date.now() - 40 * 86_400_000);
      const mid = new Date(Date.now() - 10 * 86_400_000);
      const row = (key: string, status: 'SENT' | 'DEAD' | 'PENDING', createdAt: Date) => ({
        kind: 'AUDIT' as const,
        payload: {},
        idempotencyKey: key,
        status,
        createdAt,
      });
      await h.prisma.outboxEvent.createMany({
        data: [
          row('sent-old', 'SENT', mid),
          row('sent-new', 'SENT', new Date()),
          row('dead-old', 'DEAD', old),
          row('dead-mid', 'DEAD', mid),
          row('pending-old', 'PENDING', old),
        ],
      });
      expect(await h.app.get(IntegrationsService).purgeOutbox()).toBe(2);
      const left = (await h.prisma.outboxEvent.findMany()).map((r) => r.idempotencyKey).sort();
      expect(left).toEqual(['dead-mid', 'pending-old', 'sent-new']);
    } finally {
      await h.close();
    }
  });

  it('adaptador log y none: operan sin outbox', async () => {
    const log = await app({ NOTIFIER_ADAPTER: 'log', AUDIT_ADAPTER: 'log' });
    try {
      await log.h.as(log.admin).post('/companies').send({ name: 'Acme' }).expect(201);
      expect(await log.h.prisma.outboxEvent.count()).toBe(0);
      const svc = log.h.app.get(IntegrationsService);
      expect(await svc.scanOverdue()).toBe(0);
    } finally {
      await log.h.close();
    }
  });

  it('actividades vencidas: se avisa una sola vez al owner (advisory lock + clave determinística)', async () => {
    status = 201;
    const { h, admin } = await app(CONTENT_ENV());
    try {
      const a = h.as(admin);
      await a
        .post('/activities')
        .send({
          type: 'TASK',
          subject: 'Atrasada',
          dueAt: new Date(Date.now() - 3_600_000).toISOString(),
          ownerId: 'user-otro',
        })
        .expect(201);
      await a
        .post('/activities')
        .send({
          type: 'TASK',
          subject: 'Futura',
          dueAt: new Date(Date.now() + 3_600_000).toISOString(),
        })
        .expect(201);
      const svc = h.app.get(IntegrationsService);
      await svc.flush();
      received = [];
      expect(await svc.scanOverdue()).toBe(1);
      await svc.flush();
      expect(await svc.scanOverdue()).toBe(0);
      expect(received).toHaveLength(1);
      expect(received[0]?.body).toMatchObject({
        eventKey: 'crm.activity.overdue',
        resource: { type: 'activity' },
        context: { owner: { id: 'user-otro' }, activity: { subject: 'Atrasada', type: 'TASK' } },
      });
      expect(received[0]?.body).not.toHaveProperty('actor');
      expect(received[0]?.headers['idempotency-key']).toMatch(/^crm\.activity\.overdue:/);

      // Dos workers a la vez: el advisory lock evita procesar dos veces.
      const [x, y] = await Promise.all([svc.processEventOutbox(), svc.processEventOutbox()]);
      expect(x + y).toBeLessThanOrEqual(1);
    } finally {
      await h.close();
    }
  });

  it('eventos de negocio: etapa, ganado/perdido, actividad asignada y contacto creado', async () => {
    status = 202;
    const { h, admin } = await app(CONTENT_ENV());
    try {
      const a = h.as(admin);
      const pipeline = (await a.post('/pipelines').send({ name: 'P' }).expect(201)).body as {
        stages: { id: string; name: string; kind: string }[];
      };
      const stage = (kind: string) => pipeline.stages.find((s) => s.kind === kind)!;
      const first = pipeline.stages[0]!;
      const deal = (
        await a
          .post('/deals')
          .send({ title: 'Grande', currency: 'USD', amount: 1500, stageId: first.id })
          .expect(201)
      ).body as { id: string };
      // Asignarse a uno mismo no genera `assigned`.
      expect(emitted('crm.deal.assigned')).toHaveLength(0);

      const next = pipeline.stages[1]!;
      await a.patch(`/deals/${deal.id}/stage`).send({ stageId: next.id, version: 1 }).expect(200);
      await a
        .patch(`/deals/${deal.id}/stage`)
        .send({ stageId: stage('WON').id, version: 2 })
        .expect(200);
      await a
        .patch(`/deals/${deal.id}/stage`)
        .send({ stageId: stage('LOST').id, version: 3 })
        .expect(200);
      await a
        .patch(`/deals/${deal.id}/stage`)
        .send({ stageId: stage('LOST').id, version: 4 })
        .expect(200);
      await h.app.get(IntegrationsService).flush();

      const changes = emitted('crm.deal.stage_changed');
      expect(changes).toHaveLength(3);
      expect(changes[0]?.body.context).toMatchObject({
        changes: { stage: { before: first.name, after: next.name } },
        deal: { name: 'Grande', stage: next.name, amount: 1500 },
        owner: { id: 'user-admin' },
      });
      expect(changes[0]?.headers['idempotency-key']).toBe(`crm.deal.stage_changed:${deal.id}:2`);
      const won = emitted('crm.deal.won');
      expect(won).toHaveLength(1);
      expect((won[0]?.body.context as { deal: { closedAt: string } }).deal.closedAt).toEqual(
        expect.any(String),
      );
      expect(emitted('crm.deal.lost')).toHaveLength(1);

      await a
        .post('/activities')
        .send({ type: 'TASK', subject: 'Llamar', ownerId: 'user-otro' })
        .expect(201);
      await a.post('/activities').send({ type: 'TASK', subject: 'Propia' }).expect(201);
      const contact = (await a.post('/contacts').send({ name: 'Ana' }).expect(201)).body as {
        id: string;
      };
      await h.app.get(IntegrationsService).flush();
      const assigned = emitted('crm.activity.assigned');
      expect(assigned).toHaveLength(1);
      expect(assigned[0]?.body.context).toMatchObject({
        assignee: { id: 'user-otro' },
        activity: { subject: 'Llamar' },
      });
      expect(emitted('crm.contact.created')[0]?.body).toMatchObject({
        resource: { type: 'contact', id: contact.id },
        context: { contact: { name: 'Ana' }, owner: { id: 'user-admin' } },
      });
    } finally {
      await h.close();
    }
  });

  it('CONTENT_EVENTS_ENABLED=false: no declara ni emite, y la operación de negocio sigue igual', async () => {
    status = 202;
    const { h, admin } = await app({ ...CONTENT_ENV(), CONTENT_EVENTS_ENABLED: 'false' });
    try {
      // Un deal necesita un pipeline (la base se vacía en cada test); sin él responde 422 por regla de negocio.
      await h.as(admin).post('/pipelines').send({ name: 'P' }).expect(201);
      await h
        .as(admin)
        .post('/deals')
        .send({ title: 'X', currency: 'USD', ownerId: 'user-otro' })
        .expect(201);
      const svc = h.app.get(IntegrationsService);
      await svc.flush();
      expect(await svc.declareEvents()).toBe(false);
      expect(received).toHaveLength(0);
      expect(await h.prisma.eventOutbox.count()).toBe(0);
    } finally {
      await h.close();
    }
  });

  it('declaración de eventos: PUT con prefijo crm. y contextSchema completo (con reintento ante 503)', async () => {
    const { h } = await app(CONTENT_ENV());
    try {
      const svc = h.app.get(IntegrationsService);
      status = 503;
      expect(await svc.declareEvents({ maxAttempts: 2, delayMs: () => 0 })).toBe(false);
      status = 200;
      received = [];
      expect(await svc.declareEvents({ delayMs: () => 0 })).toBe(true);
      expect(received).toHaveLength(1);
      expect(received[0]?.url).toBe('/api/content/v1/internal/events/definitions');
      expect(received[0]?.headers['x-api-key']).toBe('k-notifier');
      const events = (received[0]?.body as { events: { key: string; contextSchema: unknown[] }[] })
        .events;
      expect(events.every((e) => e.key.startsWith('crm.') && e.contextSchema.length > 0)).toBe(
        true,
      );
      expect(events.map((e) => e.key)).toContain('crm.deal.assigned');
    } finally {
      await h.close();
    }
  });

  it('compatibilidad: filas NOTIFICATION en vuelo se siguen entregando por /internal/messages (deprecado)', async () => {
    status = 201;
    const { h } = await app(CONTENT_ENV());
    try {
      await h.prisma.outboxEvent.create({
        data: {
          kind: 'NOTIFICATION',
          idempotencyKey: 'crm.deal-assigned:legacy-1:1',
          payload: {
            userId: 'user-otro',
            title: 'Se te asignó un deal',
            text: 'Viejo',
            severity: 'info',
            link: 'http://app/crm/deals/legacy-1',
            data: { dealId: 'legacy-1' },
            key: 'crm.deal-assigned:legacy-1:1',
            requestId: 'req-legacy-1',
          },
        },
      });
      expect(await h.app.get(IntegrationsService).processOutbox()).toBe(1);
      expect(received).toHaveLength(1);
      expect(received[0]?.url).toBe('/api/content/v1/internal/messages');
      expect(received[0]?.headers['idempotency-key']).toBe('crm.deal-assigned:legacy-1:1');
      expect(received[0]?.headers['x-user-reference']).toBe('user-otro');
      expect(received[0]?.body).toMatchObject({
        channel: 'inbox',
        userIds: ['user-otro'],
        subject: 'Se te asignó un deal',
        category: 'crm',
      });
      expect((await h.prisma.outboxEvent.findFirstOrThrow()).status).toBe('SENT');
    } finally {
      await h.close();
    }
  });

  it('event_outbox: 4xx de contrato = DEAD, idempotencia por clave y purga con retención', async () => {
    status = 422;
    const { h, admin } = await app({
      ...CONTENT_ENV(),
      OUTBOX_DEAD_RETENTION_DAYS: '30',
    });
    try {
      await h.as(admin).post('/contacts').send({ name: 'Ana' }).expect(201);
      const svc = h.app.get(IntegrationsService);
      await svc.flush();
      const row = await h.prisma.eventOutbox.findFirstOrThrow();
      expect(row.status).toBe('DEAD');
      expect(await h.prisma.outboxEvent.count({ where: { kind: 'AUDIT' } })).toBe(0);
      await h.prisma.eventOutbox.update({
        where: { id: row.id },
        data: { createdAt: new Date(Date.now() - 40 * 86_400_000) },
      });
      expect(await svc.purgeOutbox()).toBe(1);
      expect(await h.prisma.eventOutbox.count()).toBe(0);
    } finally {
      await h.close();
    }
  });
});
