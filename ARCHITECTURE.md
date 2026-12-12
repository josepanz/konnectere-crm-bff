# Arquitectura de konnectere-crm-bff

## Capas

```
HTTP -> guards globales -> controller (zod: parseOrBadRequest) -> service (Prisma) -> Postgres
                                          \-> IntegrationsService -> Notifier/Audit (log | http + outbox)
```

- **Módulos Nest por recurso** (`companies`, `contacts`, `deals`, `pipelines`, `activities`, `tags`, `dashboard`) con su
  controller, DTO (zod) y service. `CoreModule` (global) aporta `APP_CONFIG` y `PrismaService`; `IntegrationsModule` (global) los puertos.
- **Sin capa de repositorio**: los services usan Prisma directamente; los e2e corren contra Postgres real, que es lo que
  da confianza en concurrencia, índices y transacciones. Es una decisión deliberada para un dominio de ejemplo legible.
- **Validación** con zod 4 en el borde (`strict()` rechaza campos desconocidos); errores 400 problem+json.

## Decisiones

1. **Concurrencia optimista por `version`**: `updateMany({ where: { id, version, deletedAt: null } })` es atómico; `count = 0` se
   resuelve en 404 (no existe) o 409 (cambió). Sin locks ni `SELECT ... FOR UPDATE`.
2. **Borrado lógico**: todas las lecturas filtran `deletedAt: null`. Al borrar una empresa/contacto se desreferencian sus deals/actividades.
   Un email de un contacto borrado se reutiliza al recrearlo (se restaura el registro).
3. **Keyset pagination**: `(campo, id)` con campo NOT NULL; el cursor es opaco (base64url). `amount` se compara como `Decimal`.
4. **Búsqueda**: `ILIKE` + índices GIN `pg_trgm` (ver README). La extensión se crea en la migración inicial.
5. **Outbox + advisory lock**: las integraciones por HTTP se encolan en `outbox_event`; el worker toma `pg_try_advisory_xact_lock` dentro de
   una transacción para que una sola réplica procese; las claves de idempotencia hacen seguro un doble envío residual.
6. **Dinero**: `Decimal(18,2)` + moneda ISO 4217; el dashboard agrega por moneda con aritmética de enteros (centavos, `bigint`).
7. **Import/export en streaming**: el cuerpo `text/csv` se parsea con `csv-parse` sin cargarlo en memoria; el export escribe en tandas con backpressure.
8. **Sesión**: sólo lectura vía `bff-kit` (cookie `knx_sid`, Redis o JWE); este BFF nunca ve tokens del IdP en el navegador.

## Agregar una entidad

Ver `konnectere-crm-web/.agents/rules/new-entity.md` (de punta a punta) y, en este repo: modelo en `prisma/schema.prisma` + migración,
módulo con DTO/service/controller, permisos `crm:<recurso>.read|write`, e2e en `test/e2e/crm.e2e.test.ts`.
