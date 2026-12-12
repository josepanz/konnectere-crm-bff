import { Controller, Get, Inject, Optional } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
  type HealthIndicatorResult,
} from '@nestjs/terminus';
import { Public, REDIS_CLIENT } from '@konnectere/bff-kit';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service.js';

interface Pingable {
  ping(): Promise<unknown>;
}

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms).unref()),
  ]);

@ApiTags('health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly prisma: PrismaService,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Partial<Pingable>,
  ) {}

  /** Liveness: el proceso responde. */
  @Get()
  @HealthCheck()
  @ApiOperation({ summary: 'Liveness' })
  live() {
    return this.health.check([]);
  }

  /** Readiness: Postgres y, si la estrategia es redis, Redis. */
  @Get('ready')
  @HealthCheck()
  @ApiOperation({ summary: 'Readiness (Postgres, Redis)' })
  ready() {
    const checks: (() => Promise<HealthIndicatorResult>)[] = [
      () => this.probe('postgres', () => this.prisma.ping()),
    ];
    if (this.redis && typeof this.redis.ping === 'function') {
      const redis = this.redis as Pingable;
      checks.push(() => this.probe('redis', () => redis.ping()));
    }
    return this.health.check(checks);
  }

  private async probe(key: string, fn: () => Promise<unknown>): Promise<HealthIndicatorResult> {
    const session = this.indicators.check(key);
    try {
      await withTimeout(fn(), 3000);
      return session.up();
    } catch (error) {
      return session.down(error instanceof Error ? error.message : 'error');
    }
  }
}
