import {
  cookieSettingsFromEnv,
  type CookieSettings,
  originPolicyFromEnv,
  type OriginPolicy,
  parseServiceApiKeys,
} from '@konnectere/bff-kit';
import { z } from 'zod';
import { stripTrailingSlashes } from '../common/strip-slashes.js';

export const APP_CONFIG = Symbol('APP_CONFIG');

const adapter = z.enum(['none', 'log', 'http']);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3003),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: z.stringbool().default(false),
  SWAGGER_ENABLED: z.stringbool().optional(),

  DATABASE_URL: z.string().min(1),

  SESSION_STRATEGY: z.enum(['redis', 'jwt']).default('redis'),
  REDIS_URL: z.string().optional(),
  SESSION_JWT_KEYS: z.string().optional(),
  SESSION_JWT_ACTIVE_KID: z.string().optional(),
  SESSION_JWT_MAX_BYTES: z.coerce.number().int().positive().optional(),

  /** API interna M2M (`id:sha256hex[,..]`): hoy solo `/internal/data-audit/*`, que consume admin-bff. */
  SERVICE_API_KEYS: z.string().optional(),

  RATE_LIMIT_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),

  IMPORT_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(5 * 1024 * 1024),
  IMPORT_MAX_ROWS: z.coerce.number().int().positive().default(20_000),
  IMPORT_MAX_REPORTED_ERRORS: z.coerce.number().int().positive().default(200),

  NOTIFIER_ADAPTER: adapter.default('log'),
  NOTIFIER_URL: z.url().optional(),
  NOTIFIER_API_KEY: z.string().min(1).optional(),
  /** Emite eventos al motor de reglas de content (y los declara al arrancar). `false` = no se avisa nada. */
  CONTENT_EVENTS_ENABLED: z.stringbool().default(true),
  /** Base de la API de content (`<origen>/api/content/v1`); por defecto se deriva de `NOTIFIER_URL`. */
  CONTENT_EVENTS_URL: z.url().optional(),
  AUDIT_ADAPTER: adapter.default('log'),
  AUDIT_URL: z.url().optional(),
  AUDIT_API_KEY: z.string().min(1).optional(),
  INTEGRATION_TIMEOUT_MS: z.coerce.number().int().positive().default(3000),
  OUTBOX_POLL_SECONDS: z.coerce.number().int().min(0).default(15),
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(8),
  OUTBOX_PURGE_SECONDS: z.coerce.number().int().min(0).default(3600),
  OUTBOX_SENT_RETENTION_DAYS: z.coerce.number().int().min(0).default(7),
  OUTBOX_DEAD_RETENTION_DAYS: z.coerce.number().int().min(0).default(30),
  OVERDUE_SCAN_SECONDS: z.coerce.number().int().min(0).default(300),
});

export type AdapterKind = z.infer<typeof adapter>;

export interface HttpTarget {
  url: string;
  apiKey: string;
}

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  logLevel: string;
  trustProxy: boolean;
  swaggerEnabled: boolean;
  databaseUrl: string;
  /** Cookies del ecosistema (`COOKIE_PREFIX`, `COOKIE_SECURE`, `COOKIE_DOMAIN`): las mismas que emite auth-bff. */
  cookies: CookieSettings;
  /** Orígenes aceptados en mutaciones con sesión (`ALLOWED_ORIGINS` o el de `APP_BASE_URL`, `CSRF_ALLOW_SAME_SITE`). */
  origins: OriginPolicy;
  session: {
    strategy: 'redis' | 'jwt';
    redisUrl?: string;
    jwtKeys: { kid: string; secret: string }[];
    jwtActiveKid?: string;
    jwtMaxBytes?: number;
  };
  serviceKeys: ReadonlyMap<string, string>;
  rateLimit: { ttlMs: number; max: number };
  import: { maxBytes: number; maxRows: number; maxReportedErrors: number };
  integrations: {
    /** Motor de reglas de content: `http.url` es la base `<origen>/api/content/v1` (sin `/internal/...`). */
    events: { adapter: AdapterKind; http?: HttpTarget };
    audit: { adapter: AdapterKind; http?: HttpTarget };
    timeoutMs: number;
    outboxPollMs: number;
    outboxPurgeMs: number;
    /** Días que se conservan las filas SENT / DEAD (0 = no purgar ese estado). */
    outboxSentRetentionDays: number;
    outboxDeadRetentionDays: number;
    outboxMaxAttempts: number;
    overdueScanMs: number;
  };
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

function parseJwtKeys(raw: string | undefined): { kid: string; secret: string }[] {
  return (raw ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const index = part.indexOf(':');
      if (index <= 0)
        throw new ConfigError('SESSION_JWT_KEYS debe tener el formato kid:secret[,kid:secret]');
      return { kid: part.slice(0, index), secret: part.slice(index + 1) };
    });
}

function parseKeys(raw: string | undefined): ReadonlyMap<string, string> {
  try {
    return parseServiceApiKeys(raw);
  } catch (error) {
    throw new ConfigError(error instanceof Error ? error.message : 'SERVICE_API_KEYS inválida');
  }
}

/** Cookies desde el `env` aislado de la app (en allinone se comparten entre módulos). */
function buildCookies(env: Record<string, string | undefined>): CookieSettings {
  try {
    return cookieSettingsFromEnv(env);
  } catch (error) {
    throw new ConfigError(error instanceof Error ? error.message : 'COOKIE_* inválida');
  }
}

function buildOrigins(env: Record<string, string | undefined>): OriginPolicy {
  try {
    return originPolicyFromEnv(env);
  } catch (error) {
    throw new ConfigError(error instanceof Error ? error.message : 'ALLOWED_ORIGINS inválida');
  }
}

const MESSAGES_PATH = '/internal/messages';

/** Base de la API de content: `CONTENT_EVENTS_URL` o la `NOTIFIER_URL` histórica sin su ruta `/internal/messages`. */
function contentBase(explicit: string | undefined, notifierUrl: string | undefined): string {
  if (explicit) return stripTrailingSlashes(explicit);
  const url = stripTrailingSlashes(notifierUrl ?? '');
  if (url.endsWith(MESSAGES_PATH)) return url.slice(0, -MESSAGES_PATH.length);
  throw new ConfigError(
    `CONTENT_EVENTS_ENABLED con NOTIFIER_ADAPTER=http requiere CONTENT_EVENTS_URL (o NOTIFIER_URL terminada en ${MESSAGES_PATH})`,
  );
}

function httpTarget(
  name: string,
  adapterKind: AdapterKind,
  url: string | undefined,
  apiKey: string | undefined,
): HttpTarget | undefined {
  if (adapterKind !== 'http') return undefined;
  if (!url || !apiKey)
    throw new ConfigError(`${name}_ADAPTER=http requiere ${name}_URL y ${name}_API_KEY`);
  return { url, apiKey };
}

/** Valida el entorno y devuelve la configuración tipada. Lanza `ConfigError` con todos los problemas. */
export function loadConfig(raw: Record<string, string | undefined> = process.env): AppConfig {
  // Una variable vacía (`NOTIFIER_API_KEY=` en el .env) equivale a no definida.
  const env = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ''));
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(env)'}: ${i.message}`);
    throw new ConfigError(`Configuración inválida:\n- ${issues.join('\n- ')}`);
  }
  const e = parsed.data;
  if (e.SESSION_STRATEGY === 'redis' && !e.REDIS_URL) {
    throw new ConfigError('SESSION_STRATEGY=redis requiere REDIS_URL');
  }
  const jwtKeys = parseJwtKeys(e.SESSION_JWT_KEYS);
  if (e.SESSION_STRATEGY === 'jwt' && jwtKeys.length === 0) {
    throw new ConfigError('SESSION_STRATEGY=jwt requiere SESSION_JWT_KEYS');
  }
  const isProduction = e.NODE_ENV === 'production';
  const notifierHttp = httpTarget(
    'NOTIFIER',
    e.NOTIFIER_ADAPTER,
    e.NOTIFIER_URL,
    e.NOTIFIER_API_KEY,
  );
  const auditHttp = httpTarget('AUDIT', e.AUDIT_ADAPTER, e.AUDIT_URL, e.AUDIT_API_KEY);
  return {
    nodeEnv: e.NODE_ENV,
    isProduction,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    trustProxy: e.TRUST_PROXY,
    swaggerEnabled: e.SWAGGER_ENABLED ?? !isProduction,
    databaseUrl: e.DATABASE_URL,
    cookies: buildCookies(env),
    origins: buildOrigins(env),
    session: {
      strategy: e.SESSION_STRATEGY,
      ...(e.REDIS_URL ? { redisUrl: e.REDIS_URL } : {}),
      jwtKeys,
      ...(e.SESSION_JWT_ACTIVE_KID ? { jwtActiveKid: e.SESSION_JWT_ACTIVE_KID } : {}),
      ...(e.SESSION_JWT_MAX_BYTES ? { jwtMaxBytes: e.SESSION_JWT_MAX_BYTES } : {}),
    },
    serviceKeys: parseKeys(e.SERVICE_API_KEYS),
    rateLimit: { ttlMs: e.RATE_LIMIT_TTL_SECONDS * 1000, max: e.RATE_LIMIT_MAX },
    import: {
      maxBytes: e.IMPORT_MAX_BYTES,
      maxRows: e.IMPORT_MAX_ROWS,
      maxReportedErrors: e.IMPORT_MAX_REPORTED_ERRORS,
    },
    integrations: {
      events: {
        adapter: e.CONTENT_EVENTS_ENABLED ? e.NOTIFIER_ADAPTER : 'none',
        ...(e.CONTENT_EVENTS_ENABLED && notifierHttp
          ? {
              http: {
                url: contentBase(e.CONTENT_EVENTS_URL, notifierHttp.url),
                apiKey: notifierHttp.apiKey,
              },
            }
          : {}),
      },
      audit: { adapter: e.AUDIT_ADAPTER, ...(auditHttp ? { http: auditHttp } : {}) },
      timeoutMs: e.INTEGRATION_TIMEOUT_MS,
      outboxPollMs: e.OUTBOX_POLL_SECONDS * 1000,
      outboxMaxAttempts: e.OUTBOX_MAX_ATTEMPTS,
      outboxPurgeMs: e.OUTBOX_PURGE_SECONDS * 1000,
      outboxSentRetentionDays: e.OUTBOX_SENT_RETENTION_DAYS,
      outboxDeadRetentionDays: e.OUTBOX_DEAD_RETENTION_DAYS,
      overdueScanMs: e.OVERDUE_SCAN_SECONDS * 1000,
    },
  };
}
