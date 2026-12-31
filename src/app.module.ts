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
  DataAuditModule,
  dataAuditConfigFromEnv,
  PermissionsGuard,
  ProblemDetailsFilter,
  RATE_LIMIT_STORE,
  RateLimitGuard,
  REDIS_CLIENT,
  RequestIdMiddleware,
  SessionGuard,
  SessionModule,
  TelemetryModule,
  type RedisLike,
} from '@konnectere/bff-kit';
import { LoggerModule } from 'nestjs-pino';
import { pinoHttpOptions, rateLimitStoreFor, sessionModuleOptions } from './app.module-options.js';
import { ActivitiesModule } from './activities/activities.module.js';
import {
  anchorIntervalFromEnv,
  AUDIT_ANCHOR_INTERVAL,
  AuditAnchorJob,
} from './audit/audit-anchor.job.js';
import { APP_CONFIG, type AppConfig, loadConfig } from './config/app-config.js';
import { CsrfGuardExceptInternal } from './common/csrf-except-internal.guard.js';
import { CompaniesModule } from './companies/companies.module.js';
import { ContactsModule } from './contacts/contacts.module.js';
import { CoreModule } from './core/core.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { DealsModule } from './deals/deals.module.js';
import { HealthController } from './health/health.controller.js';
import { IntegrationsModule } from './integrations/integrations.module.js';
import { PrismaService } from './prisma/prisma.service.js';
import { PipelinesModule } from './pipelines/pipelines.module.js';
import { TagsModule } from './tags/tags.module.js';

export interface AppModuleOptions {
  env?: Record<string, string | undefined>;
  /** Cliente Redis ya creado (tests); si falta se crea desde `REDIS_URL`. */
  redis?: RedisLike;
  /** `false` en tests: no programa el outbox ni el aviso de vencidas (se invocan a mano). */
  scheduler?: boolean;
}

@Module({})
export class AppModule implements NestModule {
  static forRoot(options: AppModuleOptions = {}): DynamicModule {
    const env = options.env ?? process.env;
    const config: AppConfig = loadConfig(env);
    return {
      module: AppModule,
      imports: [
        // OpenTelemetry opcional (OTEL_ENABLED): lee el env de la app, no process.env (modo allinone).
        TelemetryModule.forRoot({ env, serviceName: 'crm-bff' }),
        CoreModule.forRoot(config),
        IntegrationsModule.forRoot(config, { scheduler: options.scheduler ?? true }),
        LoggerModule.forRoot({ pinoHttp: pinoHttpOptions(config) }),
        SessionModule.forRoot(sessionModuleOptions(config, options.redis)),
        // Auditoría de datos y eventos (PERMISSION_DENIED): opcional por DATA_AUDIT_* / AUDIT_EVENTS_*.
        DataAuditModule.forRoot({
          clientToken: PrismaService,
          config: dataAuditConfigFromEnv(env),
        }),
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
        { provide: AUDIT_ANCHOR_INTERVAL, useValue: anchorIntervalFromEnv(env) },
        AuditAnchorJob,
        // Orden: rate limit -> sesión -> CSRF (métodos no seguros) -> permisos del handler.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        // Límites por ruta (`@RateLimit`, ej. import/export CSV): Redis si el cliente lo soporta, si no memoria.
        {
          provide: RATE_LIMIT_STORE,
          inject: [{ token: REDIS_CLIENT, optional: true }],
          useFactory: rateLimitStoreFor,
        },
        { provide: APP_GUARD, useClass: RateLimitGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
        { provide: APP_GUARD, useClass: CsrfGuardExceptInternal },
        { provide: APP_GUARD, useClass: PermissionsGuard },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*path');
  }
}
