import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { cookieNamesFromEnv, type StoredSession } from '@konnectere/bff-kit';
import { AppModule } from '../../src/app.module.js';
import { configureApp, GLOBAL_PREFIX } from '../../src/bootstrap.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { TEST_ORIGIN, testEnv } from './env.js';

export { TEST_ORIGIN } from './env.js';

export const BASE = `/${GLOBAL_PREFIX}`;

class FakeRedis {
  readonly data = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.data.get(key) ?? null;
  }
  async ping(): Promise<string> {
    return 'PONG';
  }
}

export const ALL_PERMISSIONS = [
  'crm:companies.read',
  'crm:companies.write',
  'crm:contacts.read',
  'crm:contacts.write',
  'crm:deals.read',
  'crm:deals.write',
  'crm:activities.read',
  'crm:activities.write',
  'crm:pipelines.write',
  'crm:import.write',
  // Alcance global (sin estos, cada usuario ve y modifica solo lo suyo).
  'crm:companies.read.all',
  'crm:companies.write.all',
  'crm:contacts.read.all',
  'crm:contacts.write.all',
  'crm:deals.read.all',
  'crm:deals.write.all',
  'crm:activities.read.all',
  'crm:activities.write.all',
] as const;

/** Permisos de un vendedor: lee y escribe, pero solo sus propios registros. */
export const OWN_PERMISSIONS = ALL_PERMISSIONS.filter((p) => !p.endsWith('.all'));

export interface TestUser {
  userId: string;
  cookie: string;
  csrf: string;
}

export interface Harness {
  app: NestExpressApplication;
  /** Nombres de cookie de la configuración (`knx_sid`, `__Host-knx_csrf` por defecto). */
  cookieNames: { session: string; csrf: string };
  prisma: PrismaService;
  redis: FakeRedis;
  /** Agente HTTP autenticado como `user` (cookie de sesión; en mutaciones, CSRF y `Origin` del shell). */
  as(user: TestUser): Agent;
  anonymous(): request.Agent;
  user(name: string, permissions: readonly string[]): TestUser;
  reset(): Promise<void>;
  close(): Promise<void>;
}

export interface Agent {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
  put(path: string): request.Test;
  delete(path: string): request.Test;
}

export async function boot(env: Record<string, string> = {}): Promise<Harness> {
  const redis = new FakeRedis();
  const appEnv = testEnv(env);
  const cookieNames = cookieNamesFromEnv(appEnv);
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot({ env: appEnv, redis, scheduler: false })],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app, 'test');
  await app.init();
  const prisma = app.get(PrismaService);
  const http = request(app.getHttpServer());
  let counter = 0;

  const user = (name: string, permissions: readonly string[]): TestUser => {
    counter += 1;
    const sid = `sid${String(counter).padStart(14, '0')}${name}`
      .slice(0, 40)
      .replace(/[^A-Za-z0-9_-]/g, '_');
    const session: StoredSession = {
      sid,
      userId: `user-${name}`,
      provider: 'test',
      authMethod: 'local',
      username: name,
      roles: [],
      permissions: [...permissions] as StoredSession['permissions'],
      expiresAt: Date.now() + 3_600_000,
      createdAt: Date.now(),
      tokens: { accessToken: 'x', accessTokenExpiresAt: Date.now() + 3_600_000 },
    };
    redis.data.set(`knx:sess:${sid}`, JSON.stringify(session));
    return {
      userId: session.userId,
      cookie: `${cookieNames.session}=${sid}; ${cookieNames.csrf}=csrf-${name}`,
      csrf: `csrf-${name}`,
    };
  };

  const as = (u: TestUser): Agent => {
    const wrap =
      (method: 'get' | 'post' | 'patch' | 'put' | 'delete') =>
      (path: string): request.Test => {
        const req = http[method](`${BASE}${path}`).set('Cookie', u.cookie);
        return method === 'get' ? req : req.set('X-CSRF-Token', u.csrf).set('Origin', TEST_ORIGIN);
      };
    return {
      get: wrap('get'),
      post: wrap('post'),
      patch: wrap('patch'),
      put: wrap('put'),
      delete: wrap('delete'),
    };
  };

  return {
    app,
    cookieNames,
    prisma,
    redis,
    as,
    anonymous: () => request.agent(app.getHttpServer()),
    user,
    async reset() {
      await prisma.$executeRawUnsafe(
        'TRUNCATE "activity","deal","contact","company","stage","pipeline","tag","outbox_event","event_outbox" RESTART IDENTITY CASCADE',
      );
    },
    close: () => app.close(),
  };
}
