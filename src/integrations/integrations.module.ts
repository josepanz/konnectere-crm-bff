import {
  type DynamicModule,
  Global,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { HttpAudit, HttpEvents, LogAudit, LogEvents, NullAudit, NullEvents } from './adapters.js';
import { IntegrationsService } from './integrations.service.js';
import { AuditPort, EventsPort } from './ports.js';

/** Programa el reintento del outbox, la declaración de eventos y la emisión de actividades vencidas (cada tarea toma un advisory lock). */
export class IntegrationsScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(IntegrationsScheduler.name);
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly shutdown = new AbortController();

  constructor(
    private readonly service: IntegrationsService,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    const { outboxPollMs, outboxPurgeMs, overdueScanMs } = this.config.integrations;
    if (outboxPollMs > 0) {
      this.every(outboxPollMs, () => this.service.processOutbox());
      this.every(outboxPollMs, () => this.service.processEventOutbox());
    }
    if (outboxPurgeMs > 0) this.every(outboxPurgeMs, () => this.service.purgeOutbox());
    // Declaración de eventos best-effort: no bloquea el arranque (reintenta en segundo plano con backoff).
    void this.service.declareEvents({ signal: this.shutdown.signal });
    if (overdueScanMs > 0) this.every(overdueScanMs, () => this.service.scanOverdue());
  }

  onApplicationShutdown(): void {
    this.shutdown.abort();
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
    const { events, audit, timeoutMs } = config.integrations;
    const providers = [
      {
        provide: EventsPort,
        useFactory: (): EventsPort =>
          events.adapter === 'http' && events.http
            ? new HttpEvents(events.http, timeoutMs)
            : events.adapter === 'log'
              ? new LogEvents()
              : new NullEvents(),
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
      exports: [IntegrationsService, EventsPort, AuditPort],
    };
  }
}
