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

async function app(env: Record<string, string>): Promise<{ h: Harness; admin: TestUser }> {
  const h = await boot(env);
  await h.reset();
  return { h, admin: h.user('admin', ALL_PERMISSIONS) };
}

describe('adaptadores HTTP, outbox y tolerancia a fallos', () => {
  it('destino caído (503): la operación de negocio igual responde 2xx; el outbox reintenta y entrega con idempotencia', async () => {
    const { h, admin } = await app({
      NOTIFIER_ADAPTER: 'http',
      NOTIFIER_URL: `${base}/api/content/v1/internal/messages`,
      NOTIFIER_API_KEY: 'k-notifier',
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
      expect(pending.length).toBeGreaterThanOrEqual(2);
      expect(pending.every((p) => p.attempts === 1 && p.lastError === 'HTTP 503')).toBe(true);

      // El destino vuelve: el worker reintenta lo vencido.
      status = 201;
      received = [];
      const processed = await integrations.processOutbox(new Date(Date.now() + 3_600_000));
      expect(processed).toBeGreaterThanOrEqual(2);
      expect(await h.prisma.outboxEvent.count({ where: { status: 'SENT' } })).toBe(processed);

      const note = received.find((r) => r.url.includes('/internal/messages'));
      expect(note?.headers['x-api-key']).toBe('k-notifier');
      expect(note?.headers['idempotency-key']).toBe(`crm.deal-assigned:${deal.body.id}:1`);
      expect(note?.body).toMatchObject({
        channel: 'inbox',
        userIds: ['user-otro'],
        category: 'crm',
        subject: 'Se te asignó un deal',
      });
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
    const { h, admin } = await app({
      NOTIFIER_ADAPTER: 'http',
      NOTIFIER_URL: `${base}/n`,
      NOTIFIER_API_KEY: 'k',
    });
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
      expect(await svc.scanOverdue()).toBe(1);
      await svc.flush();
      expect(await svc.scanOverdue()).toBe(0);
      expect(received).toHaveLength(1);
      expect(received[0]?.body).toMatchObject({
        userIds: ['user-otro'],
        subject: 'Actividad vencida',
      });
      expect(received[0]?.headers['idempotency-key']).toMatch(/^crm\.activity-overdue:/);

      // Dos workers a la vez: el advisory lock evita procesar dos veces.
      const [x, y] = await Promise.all([svc.processOutbox(), svc.processOutbox()]);
      expect(x + y).toBeLessThanOrEqual(1);
    } finally {
      await h.close();
    }
  });
});
