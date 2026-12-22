export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://konnectere:dev-only-postgres-password@localhost:5432/konnectere_crm_test';

/** Origen del shell en los tests (`APP_BASE_URL`): las mutaciones con sesión lo mandan como un navegador. */
export const TEST_ORIGIN = 'http://localhost:5173';

/** Entorno base de tests (sin integraciones HTTP; estrategia de sesión redis con un Redis falso). */
export function testEnv(extra: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DATABASE_URL,
    REDIS_URL: 'redis://localhost:6379',
    APP_BASE_URL: TEST_ORIGIN,
    RATE_LIMIT_MAX: '100000',
    NOTIFIER_ADAPTER: 'none',
    AUDIT_ADAPTER: 'none',
    ...extra,
  };
}
