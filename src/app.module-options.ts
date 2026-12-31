import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Params } from 'nestjs-pino';
import {
  activeTraceContext,
  MemoryRateLimitStore,
  RedisRateLimitStore,
  traceLogFields,
  type RateLimitStore,
  type RedisCounterLike,
  type RedisLike,
  type SessionModuleOptions,
} from '@konnectere/bff-kit';
import type { AppConfig } from './config/app-config.js';

const REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

function requestIdOf(req: IncomingMessage): string {
  const incoming = req.headers['x-request-id'];
  const value = Array.isArray(incoming) ? incoming[0] : incoming;
  // Con OpenTelemetry activo el id por defecto es el traceId del span (igual que RequestIdMiddleware).
  const id =
    value && REQUEST_ID.test(value) ? value : (activeTraceContext()?.traceId ?? randomUUID());
  req.headers['x-request-id'] = id;
  return id;
}

/** Opciones de pino: nunca loguea tokens, cookies ni cuerpos; propaga `X-Request-Id`. */
export function pinoHttpOptions(config: AppConfig): NonNullable<Params['pinoHttp']> {
  return {
    level: config.logLevel,
    // traceId/spanId en cada línea dentro de un request trazado (OpenTelemetry activo); {} si no.
    mixin: () => traceLogFields(),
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
    genReqId: requestIdOf,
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
  };
}

export function sessionModuleOptions(config: AppConfig, redis?: RedisLike): SessionModuleOptions {
  const session = config.session;
  if (session.strategy === 'jwt') {
    return {
      strategy: 'jwt',
      serviceKeys: config.serviceKeys,
      cookies: config.cookies,
      origins: config.origins,
      jwt: {
        keys: session.jwtKeys,
        ...(session.jwtActiveKid ? { activeKid: session.jwtActiveKid } : {}),
        ...(session.jwtMaxBytes ? { maxBytes: session.jwtMaxBytes } : {}),
      },
    };
  }
  return {
    strategy: 'redis',
    serviceKeys: config.serviceKeys,
    cookies: config.cookies,
    origins: config.origins,
    ...(redis ? { redis } : { redisUrl: session.redisUrl as string }),
  };
}

/** Store de `@RateLimit`: Redis (cupo compartido entre réplicas) si el cliente soporta INCR/PEXPIRE/PTTL; si no, memoria. */
export function rateLimitStoreFor(redis?: RedisLike): RateLimitStore {
  const client = redis as Partial<RedisCounterLike> | undefined;
  const counters =
    typeof client?.incr === 'function' &&
    typeof client.pexpire === 'function' &&
    typeof client.pttl === 'function';
  return counters
    ? new RedisRateLimitStore(client as RedisCounterLike)
    : new MemoryRateLimitStore();
}
