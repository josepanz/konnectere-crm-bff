<!-- konnectere:keep -->

# Reglas específicas del crm-bff

- Es el dominio de **ejemplo** del ecosistema: mantené el código genérico (sin nombres de empresas reales) y simple de leer.
- Contrato REST bajo `/api/crm/v1` (ver README). Cambiarlo es un cambio mayor: coordinar con `konnectere-crm-web`.
- Toda entidad editable lleva `id` uuidv7, `createdBy/updatedBy`, `deletedAt` y `version`. Las escrituras exigen la
  versión esperada (`If-Match` o campo `version`) y responden 409 si cambió, 428 si falta.
- Las lecturas siempre filtran `deletedAt: null`. Listados por cursor con `paginate` (orden `(campo, id)`, campo NOT NULL).
- Permisos por handler con `@RequirePermissions`; los guards son globales (throttler, sesión, CSRF, permisos).
- Las integraciones (`IntegrationsService`) **nunca** hacen fallar la operación de negocio.
- Los e2e usan Postgres real (`TEST_DATABASE_URL`, por defecto `konnectere_crm_test` del compose); no mockear Prisma.
- Antes de commitear: `pnpm lint && pnpm typecheck && pnpm test && pnpm build` y `node scripts/check-forbidden.mjs`.
