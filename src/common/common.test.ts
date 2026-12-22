import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ConfigError, loadConfig } from '../config/app-config.js';
import { HttpAudit, HttpEvents, NullEvents } from '../integrations/adapters.js';
import { CRM_EVENTS } from '../integrations/events.js';
import { backoffMs } from '../integrations/integrations.service.js';
import { DeliveryError } from '../integrations/ports.js';
import { csvCell, csvLine, sanitizeCell } from './csv.js';
import { PreconditionRequiredException } from './errors.js';
import { expectedVersion, ifMatchVersion } from './optimistic.js';
import { decodeCursor, encodeCursor, paginate, parseSort } from './pagination.js';

describe('csv', () => {
  it('neutraliza fórmulas y escapa comillas, comas y saltos de línea', () => {
    expect(sanitizeCell('=1+1')).toBe("'=1+1");
    expect(sanitizeCell('-5+2')).toBe("'-5+2");
    expect(sanitizeCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(sanitizeCell('+595 981 123456')).toBe('+595 981 123456');
    expect(sanitizeCell('-5')).toBe('-5');
    expect(sanitizeCell('normal')).toBe('normal');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('di "hola"')).toBe('"di ""hola"""');
    expect(csvCell('x\ny')).toBe('"x\ny"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z');
    expect(csvLine(['a', 1, undefined])).toBe('a,1,\r\n');
  });
});

describe('optimistic', () => {
  it('parsea If-Match en sus formas y exige versión', () => {
    expect(ifMatchVersion({ 'if-match': '"4"' })).toBe(4);
    expect(ifMatchVersion({ 'if-match': ['W/"7"'] })).toBe(7);
    expect(ifMatchVersion({})).toBeUndefined();
    expect(() => ifMatchVersion({ 'if-match': '*' })).toThrow(BadRequestException);
    expect(expectedVersion({}, 3)).toBe(3);
    expect(expectedVersion({ 'if-match': '3' }, 3)).toBe(3);
    expect(() => expectedVersion({ 'if-match': '3' }, 4)).toThrow(BadRequestException);
    expect(() => expectedVersion({}, undefined)).toThrow(PreconditionRequiredException);
  });
});

describe('pagination', () => {
  const allowed = { name: 'string', createdAt: 'date', amount: 'decimal' } as const;

  it('parsea sort contra la lista blanca', () => {
    expect(parseSort(undefined, allowed, { field: 'createdAt', dir: 'desc' })).toEqual({
      field: 'createdAt',
      dir: 'desc',
      kind: 'date',
    });
    expect(parseSort('-name', allowed, { field: 'createdAt', dir: 'desc' })).toMatchObject({
      field: 'name',
      dir: 'desc',
    });
    expect(parseSort('+amount', allowed, { field: 'name', dir: 'asc' }).dir).toBe('asc');
    expect(() => parseSort('hack', allowed, { field: 'name', dir: 'asc' })).toThrow(
      BadRequestException,
    );
  });

  it('cursor: ida y vuelta y rechazo de basura', () => {
    expect(decodeCursor(encodeCursor({ v: 'x', id: 'abc' }))).toEqual({ v: 'x', id: 'abc' });
    expect(() => decodeCursor('###')).toThrow(BadRequestException);
    expect(() => decodeCursor(Buffer.from('{"v":{},"id":1}').toString('base64url'))).toThrow(
      BadRequestException,
    );
    const badDate = encodeCursor({ v: 'no-fecha', id: 'a' });
    return expect(
      paginate({
        limit: 1,
        cursor: badDate,
        sort: { field: 'createdAt', dir: 'asc', kind: 'date' },
        find: async () => [],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('paginate pide limit+1 y arma el siguiente cursor con (campo, id)', async () => {
    const rows = [
      { id: 'c', name: 'z' },
      { id: 'b', name: 'y' },
      { id: 'a', name: 'x' },
    ];
    const find = vi.fn(async () => rows);
    const page = await paginate<{ id: string; name: string }, unknown>({
      limit: 2,
      cursor: undefined,
      sort: { field: 'name', dir: 'desc', kind: 'string' },
      find,
    });
    expect(find).toHaveBeenCalledWith({
      after: undefined,
      orderBy: [{ name: 'desc' }, { id: 'desc' }],
      take: 3,
    });
    expect(page.items).toHaveLength(2);
    expect(decodeCursor(page.nextCursor ?? '')).toEqual({ v: 'y', id: 'b' });

    const second = vi.fn(async () => rows.slice(2));
    const last = await paginate<{ id: string; name: string }, unknown>({
      limit: 2,
      cursor: page.nextCursor ?? undefined,
      sort: { field: 'name', dir: 'desc', kind: 'string' },
      find: second,
    });
    expect(last.nextCursor).toBeNull();
    expect(second.mock.calls[0]).toBeDefined();
  });
});

describe('config', () => {
  const base = { DATABASE_URL: 'postgresql://u:p@h/db', REDIS_URL: 'redis://h' };

  it('aplica valores por defecto y apaga swagger en producción', () => {
    const dev = loadConfig(base);
    expect(dev.port).toBe(3003);
    expect(dev.swaggerEnabled).toBe(true);
    expect(dev.integrations.events.adapter).toBe('log');
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).swaggerEnabled).toBe(false);
  });

  it('cookies y orígenes del env de la app (COOKIE_PREFIX, ALLOWED_ORIGINS, APP_BASE_URL)', () => {
    const dev = loadConfig(base);
    expect(dev.cookies).toEqual({ prefix: 'knx', secure: true });
    expect(dev.origins).toEqual({ allowedOrigins: [], allowSameSite: false });
    const acme = loadConfig({
      ...base,
      COOKIE_PREFIX: 'acme',
      COOKIE_SECURE: 'false',
      COOKIE_DOMAIN: '',
      APP_BASE_URL: 'https://app.acme.test/',
      CSRF_ALLOW_SAME_SITE: 'true',
    });
    expect(acme.cookies).toEqual({ prefix: 'acme', secure: false });
    expect(acme.origins).toEqual({
      allowedOrigins: ['https://app.acme.test'],
      allowSameSite: true,
    });
    expect(() => loadConfig({ ...base, COOKIE_PREFIX: 'A-cme' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, ALLOWED_ORIGINS: 'nada' })).toThrow(ConfigError);
  });

  it('trata las variables vacías como no definidas (.env.template)', () => {
    const cfg = loadConfig({ ...base, NOTIFIER_API_KEY: '', AUDIT_URL: '', SESSION_JWT_KEYS: '' });
    expect(cfg.integrations.audit.http).toBeUndefined();
  });

  it('eventos de content: base derivada de NOTIFIER_URL, override y apagado', () => {
    const http = {
      ...base,
      NOTIFIER_ADAPTER: 'http',
      NOTIFIER_URL: 'http://c.test/api/content/v1/internal/messages/',
      NOTIFIER_API_KEY: 'k',
    };
    expect(loadConfig(http).integrations.events).toEqual({
      adapter: 'http',
      http: { url: 'http://c.test/api/content/v1', apiKey: 'k' },
    });
    expect(
      loadConfig({ ...http, CONTENT_EVENTS_URL: 'http://otro.test/api/content/v1/' }).integrations
        .events.http?.url,
    ).toBe('http://otro.test/api/content/v1');
    expect(loadConfig({ ...http, CONTENT_EVENTS_ENABLED: 'false' }).integrations.events).toEqual({
      adapter: 'none',
    });
    expect(() => loadConfig({ ...http, NOTIFIER_URL: 'http://c.test/n' })).toThrow(
      /CONTENT_EVENTS_URL/,
    );
    expect(
      loadConfig({
        ...http,
        NOTIFIER_URL: 'http://c.test/n',
        CONTENT_EVENTS_URL: 'http://c.test/v1',
      }).integrations.events.http?.url,
    ).toBe('http://c.test/v1');
  });

  it('valida: db requerida, redis/jwt, adaptadores http con url y key', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ DATABASE_URL: 'x' })).toThrow(/REDIS_URL/);
    expect(() => loadConfig({ DATABASE_URL: 'x', SESSION_STRATEGY: 'jwt' })).toThrow(/JWT_KEYS/);
    expect(() =>
      loadConfig({ DATABASE_URL: 'x', SESSION_STRATEGY: 'jwt', SESSION_JWT_KEYS: 'sin-formato' }),
    ).toThrow(/kid:secret/);
    expect(
      loadConfig({
        DATABASE_URL: 'x',
        SESSION_STRATEGY: 'jwt',
        SESSION_JWT_KEYS: 'k1:abc',
        SESSION_JWT_ACTIVE_KID: 'k1',
        SESSION_JWT_MAX_BYTES: '3000',
      }).session.jwtKeys,
    ).toEqual([{ kid: 'k1', secret: 'abc' }]);
    expect(() => loadConfig({ ...base, NOTIFIER_ADAPTER: 'http' })).toThrow(/NOTIFIER_URL/);
    expect(() =>
      loadConfig({ ...base, AUDIT_ADAPTER: 'http', AUDIT_URL: 'http://a.test/x' }),
    ).toThrow(/AUDIT_API_KEY/);
    const ok = loadConfig({
      ...base,
      AUDIT_ADAPTER: 'http',
      AUDIT_URL: 'http://a.test/x',
      AUDIT_API_KEY: 'k',
    });
    expect(ok.integrations.audit.http).toEqual({ url: 'http://a.test/x', apiKey: 'k' });
  });
});

describe('adaptadores HTTP (fetch simulado)', () => {
  const target = { url: 'http://svc.test/x', apiKey: 'key' };
  const emission = {
    eventKey: 'crm.deal.assigned',
    actor: { id: 'boss' },
    resource: { type: 'deal', id: '77' },
    context: { assignee: { id: 'ana' } },
    occurredAt: '2026-12-17T10:00:00.000Z',
    key: 'crm.deal.assigned:77:1',
    requestId: 'req-12345678',
  };
  const events = (fetchFn: unknown) =>
    new HttpEvents(
      { url: 'http://svc.test/api/content/v1', apiKey: 'key' },
      500,
      fetchFn as typeof fetch,
    );

  it('events.emit: arma ruta, cuerpo (sin clave ni requestId) y cabeceras M2M', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 202 }));
    await events(fetchFn).emit(emission);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://svc.test/api/content/v1/internal/events/emit');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('key');
    expect(headers['idempotency-key']).toBe('crm.deal.assigned:77:1');
    expect(headers['x-request-id']).toBe('req-12345678');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({ eventKey: 'crm.deal.assigned', actor: { id: 'boss' } });
    expect(body).not.toHaveProperty('key');
    expect(body).not.toHaveProperty('requestId');
  });

  it('events.declare: PUT al lote de definiciones', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));
    await events(fetchFn).declare(CRM_EVENTS);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://svc.test/api/content/v1/internal/events/definitions');
    expect(init.method).toBe('PUT');
    const body = JSON.parse(init.body as string) as { events: { key: string }[] };
    expect(body.events.map((e) => e.key)).toEqual(CRM_EVENTS.map((e) => e.key));
  });

  it('events.sendLegacyNotification (deprecado): mismo cuerpo y cabeceras que el aviso histórico', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 201 }));
    await events(fetchFn).sendLegacyNotification({
      userId: 'u1',
      title: 'T',
      text: 'x',
      severity: 'info',
      key: 'crm.deal-assigned:1:1',
      requestId: 'req-12345678',
      link: 'http://app/crm',
      data: { a: 1 },
    });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://svc.test/api/content/v1/internal/messages');
    const headers = init.headers as Record<string, string>;
    expect(headers['idempotency-key']).toBe('crm.deal-assigned:1:1');
    expect(headers['x-user-reference']).toBe('u1');
    expect(JSON.parse(init.body as string)).toMatchObject({
      channel: 'inbox',
      userIds: ['u1'],
      subject: 'T',
      category: 'crm',
      link: 'http://app/crm',
    });
  });

  it('NullEvents no marca como enviado un aviso histórico que no puede entregar', async () => {
    await expect(new NullEvents().sendLegacyNotification()).rejects.toMatchObject({
      permanent: true,
    });
  });

  it('clasifica errores: 5xx/429/red reintentables, 4xx permanentes', async () => {
    const mk = (status: number) =>
      new HttpAudit(target, 500, (async () => new Response('', { status })) as typeof fetch);
    const event = {
      actor: { userId: 'u', provider: 'p' },
      action: 'a',
      resource: { type: 't', id: 'i' },
      module: 'crm' as const,
      outcome: 'success' as const,
      requestId: 'r',
      occurredAt: new Date().toISOString(),
    };
    await expect(mk(500).record(event, 'k')).rejects.toMatchObject({ permanent: false });
    await expect(mk(429).record(event, 'k')).rejects.toMatchObject({ permanent: false });
    await expect(mk(422).record(event, 'k')).rejects.toMatchObject({ permanent: true });
    await mk(200).record(event, 'k');
    const net = new HttpAudit(target, 500, (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch);
    await expect(net.record(event, 'k')).rejects.toBeInstanceOf(DeliveryError);
  });

  it('backoff exponencial con tope de 1 hora', () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(20)).toBe(3_600_000);
  });
});
