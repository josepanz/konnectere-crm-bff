import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp, AppModule, GLOBAL_PREFIX, loadConfig } from '../../src/app.js';
import { testEnv } from '../support/env.js';

class FakeRedis {
  async get(): Promise<string | null> {
    return null;
  }
  async ping(): Promise<string> {
    return 'PONG';
  }
}
const opts = () => ({ env: testEnv(), redis: new FakeRedis(), scheduler: false });

describe('createApp (modo un solo proceso)', () => {
  let app: NestExpressApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('exporta AppModule y la fábrica de config', () => {
    expect(AppModule.forRoot(opts()).module).toBe(AppModule);
    expect(loadConfig(testEnv()).port).toBeTypeOf('number');
  });

  it('construye la app sin escuchar y aplica el prefijo por defecto', async () => {
    app = await createApp(opts());
    await app.init();
    expect(app.getHttpServer().listening).toBe(false);
    const res = await request(app.getHttpServer()).get(`/${GLOBAL_PREFIX}/health`);
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('respeta el prefijo indicado', async () => {
    app = await createApp({ ...opts(), prefix: 'api/acme/v1' });
    await app.init();
    const http = request(app.getHttpServer());
    expect((await http.get('/api/acme/v1/health')).status).toBe(200);
    // Con prefijo propio, el prefijo por defecto deja de existir.
    expect((await http.get(`/${GLOBAL_PREFIX}/health`)).status).toBe(404);
  });
});
