export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://konnectere:dev-only-postgres-password@localhost:5432/konnectere_crm_test';

/** Entorno base de tests (sin integraciones HTTP; estrategia de sesión redis con un Redis falso). */
export function testEnv(extra: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DATABASE_URL,
    REDIS_URL: 'redis://localhost:6379',
    RATE_LIMIT_MAX: '100000',
    NOTIFIER_ADAPTER: 'none',
    AUDIT_ADAPTER: 'none',
    ...extra,
  };
}
