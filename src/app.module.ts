import {
  type DynamicModule,
  type MiddlewareConsumer,
  Module,
  type NestModule,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { TerminusModule } from '@nestjs/terminus';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import {
  CsrfGuard,
  PermissionsGuard,
  ProblemDetailsFilter,
  RequestIdMiddleware,
  SessionGuard,
  SessionModule,
  type RedisLike,
} from '@konnectere/bff-kit';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { LoggerModule } from 'nestjs-pino';
import { ActivitiesModule } from './activities/activities.module.js';
import { APP_CONFIG, type AppConfig, loadConfig } from './config/app-config.js';
import { CompaniesModule } from './companies/companies.module.js';
import { ContactsModule } from './contacts/contacts.module.js';
import { CoreModule } from './core/core.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { DealsModule } from './deals/deals.module.js';
import { HealthController } from './health/health.controller.js';
import { IntegrationsModule } from './integrations/integrations.module.js';
import { PipelinesModule } from './pipelines/pipelines.module.js';
import { TagsModule } from './tags/tags.module.js';

export interface AppModuleOptions {
  env?: Record<string, string | undefined>;
  /** Cliente Redis ya creado (tests); si falta se crea desde `REDIS_URL`. */
  redis?: RedisLike;
  /** `false` en tests: no programa el outbox ni el aviso de vencidas (se invocan a mano). */
  scheduler?: boolean;
}

const REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

@Module({})
export class AppModule implements NestModule {
  static forRoot(options: AppModuleOptions = {}): DynamicModule {
    const config: AppConfig = loadConfig(options.env ?? process.env);
    const session = config.session;
    return {
      module: AppModule,
      imports: [
        CoreModule.forRoot(config),
        IntegrationsModule.forRoot(config, { scheduler: options.scheduler ?? true }),
        LoggerModule.forRoot({
          pinoHttp: {
            level: config.logLevel,
            // Nunca loguear tokens, cookies ni cuerpos.
            redact: {
              paths: [
                'req.headers.cookie',
                'req.headers.authorization',
                'req.headers["x-csrf-token"]',
                'req.headers["x-api-key"]',
                'res.headers["set-cookie"]',
                '*.password',
                '*.token',
                '*.apiKey',
              ],
              censor: '[redacted]',
            },
            genReqId: (req: IncomingMessage) => {
              const incoming = req.headers['x-request-id'];
              const value = Array.isArray(incoming) ? incoming[0] : incoming;
              const id = value && REQUEST_ID.test(value) ? value : randomUUID();
              req.headers['x-request-id'] = id;
              return id;
            },
            customProps: (req: IncomingMessage) => ({ requestId: req.headers['x-request-id'] }),
            serializers: {
              req: (req: { id: string; method: string; url: string }) => ({
                id: req.id,
                method: req.method,
                url: req.url.split('?')[0],
              }),
            },
            ...(config.nodeEnv === 'development'
              ? { transport: { target: 'pino-pretty', options: { singleLine: true } } }
              : {}),
          },
        }),
        SessionModule.forRoot(
          session.strategy === 'jwt'
            ? {
                strategy: 'jwt',
                jwt: {
                  keys: session.jwtKeys,
                  ...(session.jwtActiveKid ? { activeKid: session.jwtActiveKid } : {}),
                  ...(session.jwtMaxBytes ? { maxBytes: session.jwtMaxBytes } : {}),
                },
              }
            : {
                strategy: 'redis',
                ...(options.redis
                  ? { redis: options.redis }
                  : { redisUrl: session.redisUrl as string }),
              },
        ),
        ThrottlerModule.forRoot([
          { name: 'default', ttl: config.rateLimit.ttlMs, limit: config.rateLimit.max },
        ]),
        TerminusModule.forRoot({ errorLogStyle: 'json' }),
        CompaniesModule,
        ContactsModule,
        DealsModule,
        PipelinesModule,
        ActivitiesModule,
        TagsModule,
        DashboardModule,
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        // Orden: rate limit -> sesión -> CSRF (métodos no seguros) -> permisos del handler.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
        { provide: APP_GUARD, useClass: CsrfGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*path');
  }
}
