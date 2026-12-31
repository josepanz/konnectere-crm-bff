# konnectere-crm-bff

[![CI](https://github.com/konnectere/konnectere-crm-bff/actions/workflows/ci.yml/badge.svg)](https://github.com/konnectere/konnectere-crm-bff/actions/workflows/ci.yml)
![node](https://img.shields.io/badge/node-%3E%3D24-339933)
![license](https://img.shields.io/badge/license-MIT-blue)

BFF NestJS del dominio **CRM** de [Konnectere](https://github.com/konnectere/konnectere-platform): empresas, contactos,
deals con pipelines configurables, actividades, etiquetas, dashboard e import/export CSV. Es el **dominio de ejemplo**
que muestra cómo construir un módulo de negocio (ERP/CRM) sobre la plataforma; su MFE es
[`konnectere-crm-web`](https://github.com/konnectere/konnectere-crm-web).

> **English (short):** NestJS 12 BFF for the CRM example domain. Prisma 7 + Postgres, session from `@konnectere/bff-kit`
> (cookie `knx_sid` + CSRF), per-handler permissions, optimistic concurrency (`If-Match`/`version` -> 409), cursor
> pagination, streaming CSV import/export, optional notifier/audit integrations behind ports with an outbox.

> **Guía técnica completa** (endpoints, configuración, implementación, diagramas y troubleshooting): [`docs/guide/README.md`](./docs/guide/README.md).

## Arquitectura

```mermaid
flowchart LR
  Browser -->|cookie knx_sid + X-CSRF-Token| CRM[crm-bff :3003 /api/crm/v1]
  CRM -->|lee sesión| Redis[(Redis knx:sess)]
  CRM --> PG[(Postgres konnectere_crm)]
  CRM -. EventsPort / outbox .-> Content[motor de reglas de content /internal/events]
  CRM -. AuditPort / outbox .-> Admin[servicio de administración /internal/audit-events]
  Auth[auth-bff :3001] -->|escribe sesión| Redis
```

Guards globales, en orden: `ThrottlerGuard` -> `SessionGuard` (cookie `knx_sid`) -> `CsrfGuard` (métodos no seguros) ->
`PermissionsGuard` (`@RequirePermissions` por handler). Errores en `application/problem+json`; header `X-Request-Id`.
Detalle en [ARCHITECTURE.md](./ARCHITECTURE.md).

## Modelo de datos

```mermaid
erDiagram
  Company ||--o{ Contact : emplea
  Company ||--o{ Deal : tiene
  Contact ||--o{ Deal : "contacto de"
  Pipeline ||--|{ Stage : define
  Pipeline ||--o{ Deal : contiene
  Stage ||--o{ Deal : "etapa actual"
  Deal ||--o{ Activity : registra
  Contact ||--o{ Activity : registra
  Company ||--o{ Activity : registra
  Tag }o--o{ Company : etiqueta
  Tag }o--o{ Contact : etiqueta
  Tag }o--o{ Deal : etiqueta
  Company { uuid id string name string taxId string industry enum size string website int version }
  Contact { uuid id string name string email string phone string jobTitle int version }
  Deal { uuid id string title decimal amount string currency int probability date expectedCloseDate int version }
  Stage { uuid id string name int position int defaultProbability enum kind }
  Activity { uuid id enum type string subject datetime dueAt datetime completedAt bool system }
  OutboxEvent { uuid id enum kind json payload string idempotencyKey enum status int attempts }
```

Todas las entidades editables: `id` uuidv7 (Postgres 18 `uuidv7()`), `createdBy/updatedBy` (= `userId` de la sesión),
`deletedAt` (borrado lógico) y `version` (concurrencia optimista). Las etiquetas se borran de verdad.
`ownerId` es el `userId` de la sesión del responsable (sin FK: los usuarios viven en el auth-bff/IdP).

## Endpoints (`/api/crm/v1`)

| Recurso     | Rutas                                                                                                                                                                    | Permisos                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Empresas    | `GET/POST /companies`, `GET/PATCH/DELETE /companies/:id`, `GET /companies/:id/timeline`                                                                                  | `crm:companies.read` / `.write`                                                     |
| Contactos   | `GET/POST /contacts`, `GET/PATCH/DELETE /contacts/:id`, `GET /contacts/:id/timeline`                                                                                     | `crm:contacts.read` / `.write`                                                      |
| CSV         | `POST /contacts/import` (cuerpo `text/csv`), `GET /contacts/export`                                                                                                      | `crm:import.write` / `crm:contacts.read`                                            |
| Deals       | `GET/POST /deals`, `GET /deals/board`, `GET/PATCH/DELETE /deals/:id`, `PATCH /deals/:id/stage`                                                                           | `crm:deals.read` / `.write`                                                         |
| Pipelines   | `GET/POST /pipelines`, `GET/PATCH/DELETE /pipelines/:id`, `POST /pipelines/:id/stages`, `PATCH/DELETE /pipelines/:id/stages/:stageId`, `PUT /pipelines/:id/stages/order` | lectura: `crm:deals.read` o `crm:pipelines.write`; escritura: `crm:pipelines.write` |
| Actividades | `GET/POST /activities`, `GET/PATCH/DELETE /activities/:id`                                                                                                               | `crm:activities.read` / `.write`                                                    |
| Etiquetas   | `GET/POST /tags`, `DELETE /tags/:id`                                                                                                                                     | cualquier `*.read` / `*.write` de contactos, empresas o deals                       |
| Dashboard   | `GET /dashboard?pipelineId=`                                                                                                                                             | `crm:deals.read`                                                                    |
| Salud       | `GET /health`, `GET /health/ready` (públicos), Swagger en `/docs` (apagable con `SWAGGER_ENABLED`)                                                                       | -                                                                                   |

- **Listados**: `?limit=` (1-100, 25), `?cursor=` (opaco; devuelve `{ items, nextCursor }`), `?sort=campo|-campo`
  (lista blanca por recurso; con `dueAt` en actividades quedan fuera las que no tienen vencimiento), `?q=` y filtros propios.
  Paginación **keyset** `(campo, id)`: estable aunque se inserten filas.
- **Búsqueda**: `q` usa `ILIKE` (`contains` + `mode: insensitive` de Prisma) respaldado por índices **GIN trigram**
  (`pg_trgm`). Se eligió sobre `tsvector` porque el caso es búsqueda por prefijo/subcadena en nombres, emails y títulos,
  que `tsvector` (stemming por idioma) resuelve peor, y evita columnas generadas y un diccionario por idioma.
- **Concurrencia optimista**: `PATCH` exige `If-Match: "<version>"` o `version` en el cuerpo; `409` si cambió, `428` si falta,
  `400` si ambos difieren. `DELETE` de contactos, empresas, deals y actividades también exige la versión (`If-Match`; `428` si falta, `409` si cambió); los de pipelines/etapas/etiquetas no la necesitan. Cada escritura incrementa `version`.
- **Mover deal** (`PATCH /deals/:id/stage` `{ stageId, version, probability? }`): en una transacción actualiza etapa,
  probabilidad (por defecto la de la etapa) y `closedAt` (etapas ganado/perdido), y crea una `Activity` automática
  (`system: true`, tipo `NOTE`, "Etapa: A -> B").
- **Dashboard**: pipeline por etapa (conteo y montos por moneda), monto ponderado (`monto x probabilidad`, sólo etapas
  abiertas), ganados del mes (UTC) y actividades vencidas. Los montos se agrupan **por moneda** (no hay conversión).
- **Import CSV** (`POST /contacts/import`, `Content-Type: text/csv`, streaming): encabezados `name,email,phone,jobTitle,company,tags`
  (también en español: `nombre,correo,teléfono,cargo,empresa,etiquetas`); `tags` separadas por `;`. Cada fila se valida por separado;
  la respuesta es `{ total, created, updated, unchanged, failed, errors: [{ row, field?, message }], errorsTruncated }`.
  Idempotente por `email` (reimportar no cambia nada: `unchanged`); la empresa y las etiquetas se crean si no existen; restaura contactos
  borrados. Topes: `IMPORT_MAX_BYTES` (413) e `IMPORT_MAX_ROWS` (413; lo ya procesado queda aplicado).
- **Export CSV**: tandas de 500 filas con backpressure y los mismos filtros del listado; neutraliza inyección de fórmulas.

## Permisos

`crm:companies.read|write`, `crm:contacts.read|write`, `crm:deals.read|write`, `crm:activities.read|write`,
`crm:pipelines.write`, `crm:import.write` (y `platform:admin`). El realm de dev del platform
(`compose/keycloak/konnectere-realm.json`) define los 11 permisos del CRM (`crm:contacts.read|write|remove`,
`crm:companies.read|write`, `crm:deals.read|write`, `crm:activities.read|write`, `crm:pipelines.write`, `crm:import.write`).
El rol `crm-manager` los incluye todos; `crm-viewer` sólo tiene lectura (`contacts.read`, `deals.read`, `companies.read`,
`activities.read`). El usuario `demo.admin` tiene `platform-admin` y `demo.viewer` tiene `crm-viewer`.

### Alcance por dueño (BOLA)

Empresas, contactos, deals y actividades tienen dueño (`ownerId`). Sin `crm:<recurso>.read.all` un usuario solo lee sus
registros: el listado, el tablero, el export, las líneas de tiempo y el dashboard se filtran por el usuario de la sesión
(un `ownerId` ajeno en el query se ignora) y la lectura por id de un registro ajeno responde **404**. Sin
`crm:<recurso>.write.all` solo edita, mueve o borra los suyos (**404** si no) y no puede asignar a otro usuario
(**403**); el import tampoco pisa contactos vivos de otro usuario (la fila queda como fallida). En el realm de dev,
`crm-manager` tiene todos los `.all` y `crm-viewer` los `.read.all`.

## Integraciones opcionales (puertos)

| Puerto       | Adaptadores           | Dispara                                                                                                  | Destino                                                                                                                                             |
| ------------ | --------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EventsPort` | `none`, `log`, `http` | eventos `crm.*` (deal creado/asignado/etapa/ganado/perdido, actividad asignada/vencida, contacto creado) | `PUT /internal/events/definitions` (al arrancar) y `POST /internal/events/emit` de content: las reglas de content-web deciden a quién y cómo avisar |
| `AuditPort`  | `none`, `log`, `http` | toda escritura de negocio                                                                                | `POST /api/admin/v1/internal/audit-events`                                                                                                          |

Nunca rompen la operación de negocio. Con `http`, cada evento se guarda en la tabla `outbox_event` y se intenta de inmediato;
si falla (red, timeout, 5xx, 408/429) queda `PENDING` con backoff exponencial (30 s x 2^n, tope 1 h) y un worker lo reintenta
(`OUTBOX_POLL_SECONDS`) bajo `pg_try_advisory_xact_lock`, de modo que sólo una réplica procesa. Un 4xx de contrato o superar
`OUTBOX_MAX_ATTEMPTS` lo deja `DEAD`. Cada entrega lleva `X-Api-Key`, `Idempotency-Key` (estable por hecho de negocio en los eventos),
`X-Source-Service: crm` y `X-Request-Id`. Las claves de dev (DEV-ONLY) de `NOTIFIER_API_KEY` y `AUDIT_API_KEY` están en `.env.template`; sus hashes SHA-256 (id `crm`) en `SERVICE_API_KEYS` de los `.env.template` de konnectere-content y konnectere-admin-bff.

Smoke contra los servicios reales (2026-12-12, content y admin-bff levantados con su `.env.template`): crear un deal asignado a otro usuario genera la notificación `inbox` en content (visible en el ledger con `reference`) y un `audit_event` `crm.deal.create` (source `crm`) en admin-bff; con content caído la operación responde 201 (~0,7 s) y el evento queda `PENDING` (`attempts=1`), y al volver content el worker lo entrega y pasa a `SENT` (`attempts=2`). Una clave inválida da 401 y el evento queda `DEAD`. Cuerpo de auditoría: `{ actor:{userId,provider}, action, resource:{type,id}, module:'crm', outcome, metadata?, requestId, occurredAt }`.

## Variables de entorno

| Grupo       | Variables                                                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Servidor    | `NODE_ENV`, `PORT` (3003), `LOG_LEVEL`, `TRUST_PROXY`, `SWAGGER_ENABLED`                                                                             |
| Datos       | `DATABASE_URL` (Postgres, base `konnectere_crm`)                                                                                                     |
| Sesión      | `SESSION_STRATEGY` (`redis`\|`jwt`), `REDIS_URL`, `SESSION_JWT_KEYS`, `SESSION_JWT_ACTIVE_KID`, `SESSION_JWT_MAX_BYTES` (iguales a los del auth-bff) |
| Rate limit  | `RATE_LIMIT_TTL_SECONDS`, `RATE_LIMIT_MAX`                                                                                                           |
| Import      | `IMPORT_MAX_BYTES`, `IMPORT_MAX_ROWS`, `IMPORT_MAX_REPORTED_ERRORS`                                                                                  |
| Eventos     | `NOTIFIER_ADAPTER` (`none`\|`log`\|`http`), `NOTIFIER_URL`, `NOTIFIER_API_KEY`, `CONTENT_EVENTS_ENABLED`, `CONTENT_EVENTS_URL`                       |
| Auditoría   | `AUDIT_ADAPTER`, `AUDIT_URL`, `AUDIT_API_KEY`                                                                                                        |
| Integración | `INTEGRATION_TIMEOUT_MS`, `OUTBOX_POLL_SECONDS` (0 = sin worker), `OUTBOX_MAX_ATTEMPTS`, `OVERDUE_SCAN_SECONDS` (0 = sin escaneo)                    |

Valores de desarrollo en [`.env.template`](./.env.template).

## Desarrollo local

```bash
# 1) Infra del platform (Postgres con la base konnectere_crm, Redis, Keycloak)
cd ../konnectere-platform/compose && docker compose --profile infra --profile idp up -d
# 2) Auth BFF (:3001) para tener sesión: ver su README (.env.template)
# 3) Este BFF
cp .env.template .env
env "npm_config_//npm.pkg.github.com/:_authToken=$(gh auth token)" pnpm install
pnpm db:migrate          # prisma migrate deploy
pnpm build && pnpm db:seed   # datos demo ficticios (SEED_OWNER_ID = userId del responsable, opcional)
pnpm dev                 # http://localhost:3003/api/crm/v1/health
```

Para que un usuario del realm de dev use todo el CRM necesita el rol `crm-manager` (o `platform-admin`, como `demo.admin`); `demo.viewer` sólo lee.
El seed (`src/cli/seed.ts`) crea un pipeline "Ventas" con 6 etapas, 8 empresas (Acme, Globex, Initech...), 24 contactos, 30 deals
y actividades; se niega a correr con `NODE_ENV=production` y es idempotente (`--force` agrega igualmente).

## Pruebas

`pnpm test` corre unitarios (`src/**/*.test.ts`) y e2e (`test/e2e`) con cobertura (umbral 80 % de líneas). Los e2e usan **Postgres real**:
`TEST_DATABASE_URL` (por defecto `konnectere_crm_test` en el Postgres del compose; se crea y migra solo). En CI es un servicio `postgres:18`.
La sesión se simula con un Redis falso que contiene sesiones `StoredSession`.

## Observabilidad (OpenTelemetry, opcional)

`TelemetryModule` de bff-kit está conectado en `AppModule` y **apagado por defecto**: sin `OTEL_ENABLED=true` no se carga
ningún paquete de OpenTelemetry. La configuración se lee del `env` de la app (el que recibe `createApp`), así cada BFF
alojado en un mismo proceso decide por su cuenta; el SDK es uno por proceso.

- Encender: `OTEL_ENABLED=true`, `OTEL_EXPORTER_OTLP_ENDPOINT` (OTLP/HTTP, default `http://localhost:4318`) y, para
  instrumentar módulos ESM, `NODE_OPTIONS="--import @konnectere/bff-kit/telemetry/register"`. Variables comentadas en
  [`.env.template`](./.env.template). `OTEL_SERVICE_NAME` por defecto: `crm-bff`.
- Paquetes: `@opentelemetry/*` y `@prisma/instrumentation` son `optionalDependencies` (se instalan con `pnpm install`).
  La imagen Docker no las incluye salvo `--build-arg WITH_OTEL=true`.
- Logs: cada línea de pino lleva `traceId`/`spanId` dentro de un request trazado, y `X-Request-Id` usa el traceId si el
  cliente no mandó uno.

Guía completa (variables, visor local con Jaeger, flujo de punta a punta):
[konnectere-platform/docs/guide/observabilidad.md](https://github.com/konnectere/konnectere-platform/blob/develop/docs/guide/observabilidad.md).

## Docker y Kubernetes

`Dockerfile` multi-stage (Node 24, usuario no root, tini, healthcheck); el token de GitHub Packages entra como _build secret_.
`k8s/` (kustomize: base + overlays develop/qa/production) corre `prisma migrate deploy` en un initContainer. `docker compose up --build` prueba la imagen local.

## Releases

semantic-release: `master` = estable (`latest`), `qa` = `X.Y.Z-next.N`, `develop` = `X.Y.Z-beta.N`. Imágenes en `ghcr.io/konnectere/konnectere-crm-bff`
con la versión exacta y el tag móvil `latest`/`next`/`beta` según la rama.
