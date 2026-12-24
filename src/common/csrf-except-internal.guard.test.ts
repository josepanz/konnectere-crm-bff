import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  AUDIT_EVENT_SINK,
  SESSION_OPTIONS,
  type AuditEventDraft,
  type SessionModuleOptions,
} from '@konnectere/bff-kit';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config/app-config.js';
import { CsrfGuardExceptInternal } from './csrf-except-internal.guard.js';

const ORIGIN = 'http://localhost:5173';

function context(request: {
  method: string;
  url: string;
  headers: Record<string, string>;
}): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

/** Construye el guard con la DI de Nest (hereda la inyección de `CsrfGuard`). */
async function guardFor(env: Record<string, string>) {
  const config = loadConfig({
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    ...env,
  });
  const options: SessionModuleOptions = { cookies: config.cookies, origins: config.origins };
  const events: AuditEventDraft[] = [];
  const moduleRef = await Test.createTestingModule({
    providers: [
      Reflector,
      CsrfGuardExceptInternal,
      { provide: SESSION_OPTIONS, useValue: options },
      { provide: AUDIT_EVENT_SINK, useValue: { emit: (e: AuditEventDraft) => events.push(e) } },
    ],
  }).compile();
  return { guard: moduleRef.get(CsrfGuardExceptInternal), events };
}

const post = (url: string, headers: Record<string, string>) =>
  context({ method: 'POST', url, headers });

describe('CsrfGuardExceptInternal (subclase de CsrfGuard)', () => {
  it('fuera de /internal valida origen y double-submit con los nombres configurados', async () => {
    const { guard, events } = await guardFor({ APP_BASE_URL: ORIGIN });
    const cookie = '__Host-knx_sid=s1; __Host-knx_csrf=t1';
    const ok = { cookie, 'x-csrf-token': 't1', host: 'crm.internal' };
    expect(guard.canActivate(post('/api/crm/v1/companies', { ...ok, origin: ORIGIN }))).toBe(true);
    expect(
      guard.canActivate(post('/api/crm/v1/companies', { ...ok, 'sec-fetch-site': 'same-origin' })),
    ).toBe(true);
    expect(() =>
      guard.canActivate(post('/api/crm/v1/companies', { ...ok, origin: 'https://evil.acme.test' })),
    ).toThrow(ForbiddenException);
    expect(() =>
      guard.canActivate(post('/api/crm/v1/companies', { ...ok, 'sec-fetch-site': 'cross-site' })),
    ).toThrow(ForbiddenException);
    expect(() => guard.canActivate(post('/api/crm/v1/companies', ok))).toThrow(ForbiddenException);
    // Con `COOKIE_SECURE` por defecto (`true`) la CSRF sin `__Host-` no vale.
    expect(() =>
      guard.canActivate(
        post('/api/crm/v1/companies', {
          ...ok,
          cookie: '__Host-knx_sid=s1; knx_csrf=t1',
          origin: ORIGIN,
        }),
      ),
    ).toThrow(ForbiddenException);
    expect(events.map((e) => (e.detail as { reason: string }).reason)).toEqual([
      'origin-not-allowed',
      'cross-site',
      'no-origin-with-session',
      'token',
    ]);
  });

  it('respeta COOKIE_PREFIX y COOKIE_SECURE=false', async () => {
    const { guard } = await guardFor({ COOKIE_PREFIX: 'acme', COOKIE_SECURE: 'false' });
    const headers = {
      cookie: 'acme_sid=s1; acme_csrf=t1',
      'x-csrf-token': 't1',
      'sec-fetch-site': 'same-origin',
    };
    expect(guard.canActivate(post('/api/crm/v1/companies', headers))).toBe(true);
    expect(() =>
      guard.canActivate(
        post('/api/crm/v1/companies', { ...headers, cookie: 'knx_sid=s1; knx_csrf=t1' }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('/internal/* (M2M) no pasa por CSRF ni por la validación de origen', async () => {
    const { guard, events } = await guardFor({ APP_BASE_URL: ORIGIN });
    expect(
      guard.canActivate(
        post('/api/crm/v1/internal/data-audit/verify', { 'x-api-key': 'k', host: 'crm' }),
      ),
    ).toBe(true);
    expect(events).toEqual([]);
  });
});
