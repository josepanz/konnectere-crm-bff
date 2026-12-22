import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  boot,
  TEST_ORIGIN,
  type Harness,
  type TestUser,
} from '../support/harness.js';

// Auditoría de datos contra Prisma 7 y Postgres reales (el CI de este repo ya levanta Postgres): valida `auditPrisma`,
// el trigger, los endpoints internos M2M y el evento PERMISSION_DENIED por outbox.
const KEY = 'test-service-key';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36';
const AUDIT_ENV = {
  SERVICE_API_KEYS: `admin-bff:${createHash('sha256').update(KEY).digest('hex')}`,
  AUDIT_SOURCE_ID: 'crm-bff',
  DATA_AUDIT_ENABLED: 'true',
  DATA_AUDIT_ANCHOR_INTERVAL_MS: '0',
  AUDIT_EVENTS_ENABLED: 'true',
  AUDIT_EVENTS_INGEST_URL: 'http://admin-bff.test/api/admin/v1/internal/audit-events',
  AUDIT_EVENTS_API_KEY: 'k',
  // Sin despacho automático: el evento se inspecciona en el outbox.
  AUDIT_EVENTS_INTERVAL_MS: '3600000',
};

interface LogRow {
  operation: 'I' | 'U' | 'D';
  aud_version: number;
  changed_columns: string[];
  actor: string;
  reason: string | null;
  trace_id: string | null;
  ip: string | null;
  user_agent: string | null;
  source: string | null;
  tx_id: string;
}

let h: Harness;
let admin: TestUser;
let viewer: TestUser;

const log = (table: string, recordId: string) =>
  h.prisma.$queryRawUnsafe<LogRow[]>(
    `SELECT operation, aud_version, changed_columns, actor, reason, trace_id, ip, user_agent, source, tx_id::text
       FROM data_audit_log l WHERE table_name = $1 AND record_id = $2 ORDER BY l.seq`,
    table,
    recordId,
  );

beforeAll(async () => {
  h = await boot(AUDIT_ENV);
});
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.reset();
  await h.prisma.$executeRawUnsafe('DELETE FROM audit_event_outbox');
  admin = h.user('admin', ALL_PERMISSIONS);
  viewer = h.user('viewer', ['crm:contacts.read']);
});

describe('auditoría de datos (auditPrisma + trigger)', () => {
  it('create, update y borrado lógico dejan actor, motivo, traza, IP y user-agent', async () => {
    const a = h.as(admin);
    const created = await a
      .post('/contacts')
      .set('X-Request-Id', 'trace-create-0001')
      .set('X-Change-Reason', 'alta desde ventas')
      .set('User-Agent', UA)
      .send({ name: 'Ana', email: 'ana@example.test' })
      .expect(201);
    const id = created.body.id as string;
    await a
      .patch(`/contacts/${id}`)
      .set('X-Request-Id', 'trace-update-0001')
      .set('X-Change-Reason', 'correccion de nombre')
      .send({ name: 'Ana María', version: created.body.version })
      .expect(200);
    await a
      .delete(`/contacts/${id}`)
      .set('If-Match', '2')
      .set('X-Request-Id', 'trace-delete-0001')
      .expect(204);

    const rows = await log('contact', id);
    expect(rows.map((r) => [r.operation, r.aud_version])).toEqual([
      ['I', 1],
      ['U', 2],
      ['U', 3],
    ]);
    expect(rows[0]).toMatchObject({
      actor: 'user:user-admin',
      reason: 'alta desde ventas',
      trace_id: 'trace-create-0001',
      user_agent: 'Chrome / Windows',
      source: 'http',
    });
    expect(rows[0]?.ip).toMatch(/\.x$|::$/);
    expect(rows[1]).toMatchObject({
      reason: 'correccion de nombre',
      trace_id: 'trace-update-0001',
    });
    expect(rows[1]?.changed_columns).toContain('name');
    expect(rows[2]?.changed_columns).toContain('deletedAt');
  });

  it('las transacciones interactivas de los servicios comparten transacción, actor y traza', async () => {
    const res = await h
      .as(admin)
      .post('/pipelines')
      .set('X-Request-Id', 'trace-pipeline-0001')
      .send({ name: 'Ventas' })
      .expect(201);
    const pipelineRows = await log('pipeline', res.body.id as string);
    expect(pipelineRows).toHaveLength(1);
    expect(pipelineRows[0]).toMatchObject({
      actor: 'user:user-admin',
      trace_id: 'trace-pipeline-0001',
    });
    const stages = await h.prisma.$queryRawUnsafe<{ actor: string; tx_id: string }[]>(
      `SELECT actor, tx_id::text FROM data_audit_log WHERE table_name = 'stage' AND trace_id = $1`,
      'trace-pipeline-0001',
    );
    expect(stages.length).toBeGreaterThan(0);
    expect(stages.every((s) => s.actor === 'user:user-admin')).toBe(true);
    expect(new Set([...stages.map((s) => s.tx_id), pipelineRows[0]?.tx_id]).size).toBe(1);
  });

  it('una escritura sin contexto (script) queda como system:<application_name>', async () => {
    const tag = await h.prisma.tag.create({ data: { name: 'directo', createdBy: 'script' } });
    const rows = await log('tag', tag.id);
    expect(rows[0]?.actor).toMatch(/^system:/);
  });

  it('endpoints internos M2M: listado, historial y verificación con la clave de admin-bff', async () => {
    const created = await h
      .as(admin)
      .post('/contacts')
      .set('X-Request-Id', 'trace-internal-0001')
      .send({ name: 'Beto' })
      .expect(201);
    const id = created.body.id as string;
    const base = '/api/crm/v1/internal/data-audit';
    await h.anonymous().get(base).expect(401);
    await h.anonymous().get(base).set('X-Api-Key', 'otra').expect(401);
    const list = await h
      .anonymous()
      .get(base)
      .query({ table: 'contact', recordId: id })
      .set('X-Api-Key', KEY)
      .expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({
      source: 'crm-bff',
      table: 'contact',
      operation: 'I',
    });
    const history = await h
      .anonymous()
      .get(`${base}/records/contact/${id}/history`)
      .set('X-Api-Key', KEY)
      .expect(200);
    expect(history.body.versions).toHaveLength(1);
    const verify = await h
      .anonymous()
      .post(`${base}/verify`)
      .set('X-Api-Key', KEY)
      .send({ table: 'contact', recordId: id })
      .expect(201);
    expect(verify.body).toMatchObject({ ok: true, scope: 'record' });
  });

  it('PERMISSION_DENIED: un 403 deja el evento en el outbox sin cambiar la respuesta', async () => {
    const res = await h.as(viewer).post('/contacts').send({ name: 'X' }).expect(403);
    expect(res.headers['content-type']).toMatch(/problem\+json/);
    let rows: { payload: { code: string; outcome: string; actor: string; module?: string } }[] = [];
    for (let i = 0; i < 20 && rows.length === 0; i += 1) {
      rows = await h.prisma.$queryRawUnsafe(
        `SELECT payload FROM audit_event_outbox WHERE payload->>'code' = 'PERMISSION_DENIED'`,
      );
      if (rows.length === 0) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(rows[0]?.payload).toMatchObject({
      code: 'PERMISSION_DENIED',
      outcome: 'denied',
      actor: 'user:user-viewer',
    });
  });
});

describe('CSRF y rutas internas', () => {
  it('las mutaciones normales siguen exigiendo CSRF; /internal es M2M y no lo exige', async () => {
    await h
      .anonymous()
      .post('/api/crm/v1/companies')
      .set('Cookie', admin.cookie)
      .set('Origin', TEST_ORIGIN)
      .send({ name: 'X' })
      .expect(403);
    await h.anonymous().post('/api/crm/v1/internal/data-audit/verify').send({}).expect(401);
  });
});

describe('auditoría desactivada por configuración', () => {
  it('con DATA_AUDIT_ENABLED=false no monta /internal/data-audit y el CRM funciona igual', async () => {
    const off = await boot({
      ...AUDIT_ENV,
      DATA_AUDIT_ENABLED: 'false',
      AUDIT_EVENTS_ENABLED: 'false',
    });
    try {
      const user = off.user('solo', ALL_PERMISSIONS);
      await off
        .anonymous()
        .get('/api/crm/v1/internal/data-audit')
        .set('X-Api-Key', KEY)
        .expect(404);
      await off.as(user).post('/companies').send({ name: 'Sin auditoría' }).expect(201);
    } finally {
      await off.close();
    }
  });
});
