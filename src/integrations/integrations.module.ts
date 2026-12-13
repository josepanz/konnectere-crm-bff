import {
  type DynamicModule,
  Global,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import {
  HttpAudit,
  HttpNotifier,
  LogAudit,
  LogNotifier,
  NullAudit,
  NullNotifier,
} from './adapters.js';
import { IntegrationsService } from './integrations.service.js';
import { AuditPort, NotifierPort } from './ports.js';

/** Programa el reintento del outbox y el aviso de actividades vencidas (cada tarea toma un advisory lock). */
export class IntegrationsScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(IntegrationsScheduler.name);
  private readonly timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly service: IntegrationsService,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    const { outboxPollMs, outboxPurgeMs, overdueScanMs } = this.config.integrations;
    if (outboxPollMs > 0) this.every(outboxPollMs, () => this.service.processOutbox());
    if (outboxPurgeMs > 0) this.every(outboxPurgeMs, () => this.service.purgeOutbox());
    if (overdueScanMs > 0) this.every(overdueScanMs, () => this.service.scanOverdue());
  }

  onApplicationShutdown(): void {
    this.timers.forEach(clearInterval);
  }

  private every(ms: number, task: () => Promise<number>): void {
    const timer = setInterval(() => {
      task().catch((error: unknown) =>
        this.logger.warn(
          `tarea programada falló: ${error instanceof Error ? error.message : error}`,
        ),
      );
    }, ms);
    timer.unref();
    this.timers.push(timer);
  }
}

@Global()
@Module({})
export class IntegrationsModule {
  static forRoot(
    config: AppConfig,
    options: { scheduler: boolean } = { scheduler: true },
  ): DynamicModule {
    const { notifier, audit, timeoutMs } = config.integrations;
    const providers = [
      {
        provide: NotifierPort,
        useFactory: (): NotifierPort =>
          notifier.adapter === 'http' && notifier.http
            ? new HttpNotifier(notifier.http, timeoutMs)
            : notifier.adapter === 'log'
              ? new LogNotifier()
              : new NullNotifier(),
      },
      {
        provide: AuditPort,
        useFactory: (): AuditPort =>
          audit.adapter === 'http' && audit.http
            ? new HttpAudit(audit.http, timeoutMs)
            : audit.adapter === 'log'
              ? new LogAudit()
              : new NullAudit(),
      },
      IntegrationsService,
      ...(options.scheduler
        ? [
            {
              provide: IntegrationsScheduler,
              inject: [IntegrationsService, APP_CONFIG],
              useFactory: (service: IntegrationsService, cfg: AppConfig) =>
                new IntegrationsScheduler(service, cfg),
            },
          ]
        : []),
    ];
    return {
      module: IntegrationsModule,
      providers,
      exports: [IntegrationsService, NotifierPort, AuditPort],
    };
  }
}
