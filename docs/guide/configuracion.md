# Configuración de konnectere-crm-bff

Variables validadas al arrancar en `src/config/app-config.ts`. Si algo falla, el proceso termina con `Configuración inválida:` y la lista de problemas. **Las variables vacías se tratan como no definidas** (por ejemplo `NOTIFIER_API_KEY=` en el `.env`).

Convenciones: **Req.** `sí` = obligatoria; `condicional` = obligatoria bajo la condición indicada. Los ejemplos son ficticios.

## 1. Servidor

| Variable          | Tipo                                    | Default                 | Req. | Descripción                                                                       | Ejemplo                 |
| ----------------- | --------------------------------------- | ----------------------- | ---- | --------------------------------------------------------------------------------- | ----------------------- |
| `NODE_ENV`        | `development` \| `test` \| `production` | `development`           | no   | Con `production`, Swagger queda apagado por defecto y el seed se niega a correr.  | `NODE_ENV=production`   |
| `PORT`            | int 1–65535                             | `3003` (imagen: `3000`) | no   | Puerto de escucha. La imagen fija `PORT=3000`.                                    | `PORT=3003`             |
| `LOG_LEVEL`       | `fatal` … `trace`, `silent`             | `info`                  | no   | Nivel de pino. Redacta cookies, `authorization`, `x-api-key`, tokens y passwords. | `LOG_LEVEL=info`        |
| `TRUST_PROXY`     | boolean                                 | `false`                 | no   | Activar detrás de ingress.                                                        | `TRUST_PROXY=true`      |
| `SWAGGER_ENABLED` | boolean                                 | `!production`           | no   | Publica `/api/crm/v1/docs`.                                                       | `SWAGGER_ENABLED=false` |

## 2. Base de datos

| Variable       | Tipo              | Default | Req. | Descripción                                                                                                                                          | Ejemplo                                                        |
| -------------- | ----------------- | ------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `DATABASE_URL` | string (Postgres) | —       | sí   | Base del CRM (contactos, empresas, deals, pipelines, actividades, etiquetas, outbox). Requiere `pg_trgm` para la búsqueda `q` (índices GIN trigram). | `postgresql://<usuario>:<clave>@localhost:5432/konnectere_crm` |

## 3. Sesión (la lee; no la emite)

Mismo criterio que admin: debe coincidir con `konnectere-auth-bff` (misma estrategia, mismo Redis o mismas claves JWE).

| Variable                 | Tipo                        | Default            | Req.                  | Descripción                                    | Ejemplo                                 |
| ------------------------ | --------------------------- | ------------------ | --------------------- | ---------------------------------------------- | --------------------------------------- |
| `SESSION_STRATEGY`       | `redis` \| `jwt`            | `redis`            | no                    | Estrategia de lectura de la sesión.            | `SESSION_STRATEGY=redis`                |
| `REDIS_URL`              | URL                         | —                  | condicional (`redis`) | Redis de sesiones. Usado también en readiness. | `REDIS_URL=redis://localhost:6379`      |
| `SESSION_JWT_KEYS`       | `kid:secreto[,kid:secreto]` | —                  | condicional (`jwt`)   | Claves compartidas con auth-bff.               | `SESSION_JWT_KEYS=k1:<BASE64_32_BYTES>` |
| `SESSION_JWT_ACTIVE_KID` | string                      | primera clave      | no                    | —                                              | `SESSION_JWT_ACTIVE_KID=k1`             |
| `SESSION_JWT_MAX_BYTES`  | int > 0                     | default de bff-kit | no                    | Tope de la cookie JWE.                         | `SESSION_JWT_MAX_BYTES=3500`            |

### Cookies y CSRF (iguales a konnectere-auth-bff)

auth-bff emite las cookies; este BFF solo las lee, así que estas variables deben tener **los mismos valores** en toda la
instancia (`sessionOptionsFromEnv`/`cookieSettingsFromEnv` de `@konnectere/bff-kit`, siempre con el `env` aislado de
`createApp`).

| Variable               | Tipo                    | Default                  | Req. | Descripción                                                                                                                                                                        | Ejemplo                                 |
| ---------------------- | ----------------------- | ------------------------ | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `COOKIE_PREFIX`        | `^[a-z][a-z0-9]{1,15}$` | `knx`                    | no   | Nombres `<prefijo>_sid` (sesión) y `<prefijo>_csrf`. Inválido: no arranca.                                                                                                         | `COOKIE_PREFIX=acme`                    |
| `COOKIE_SECURE`        | boolean                 | `true`                   | no   | Con `true` y sin `COOKIE_DOMAIN` la cookie CSRF que se acepta es `__Host-<prefijo>_csrf`; con `false` (solo http local) o con dominio, `<prefijo>_csrf`. Nunca se aceptan las dos. | `COOKIE_SECURE=false` (solo dev http)   |
| `COOKIE_DOMAIN`        | string                  | —                        | no   | Igual que auth-bff (con dominio la CSRF no lleva `__Host-`).                                                                                                                       | `COOKIE_DOMAIN=acme.test`               |
| `APP_BASE_URL`         | URL                     | —                        | no   | Origen del shell: base de la allowlist de origen si falta `ALLOWED_ORIGINS`.                                                                                                       | `APP_BASE_URL=https://app.acme.test`    |
| `ALLOWED_ORIGINS`      | CSV de orígenes         | origen de `APP_BASE_URL` | no   | Orígenes aceptados en mutaciones con sesión, además del propio host. Mal formado: no arranca.                                                                                      | `ALLOWED_ORIGINS=https://app.acme.test` |
| `CSRF_ALLOW_SAME_SITE` | boolean                 | `false`                  | no   | Sin `Origin`, acepta `Sec-Fetch-Site: same-site` (subdominio hermano).                                                                                                             | `CSRF_ALLOW_SAME_SITE=true`             |

En métodos no seguros con sesión, `CsrfGuard` valida primero el origen y después el double-submit:

- `Origin` del propio host o de la allowlist: pasa. Otro `Origin` (o `null`): `403`.
- Sin `Origin`: `Sec-Fetch-Site: same-origin`/`none` pasa; `same-site` solo con `CSRF_ALLOW_SAME_SITE=true`; `cross-site`: `403`.
- Sin ninguno de los dos y con cookie de sesión (curl, scripts): `403`. Las rutas M2M `@ServiceToService()` con
  `X-Api-Key` y sin cookie no pasan por esta validación.

Cada rechazo emite el evento de auditoría `CSRF_REJECTED` (`reason`: `origin-not-allowed`, `cross-site`,
`same-site-not-allowed`, `no-origin-with-session` o `token`). Scripts y pruebas que muten con sesión deben mandar
`Origin` (el de `APP_BASE_URL`) o `Sec-Fetch-Site: same-origin`. Contrato completo: `docs/guide/cookies-y-csrf.md` de
konnectere-platform.

## 4. Rate limit

| Variable                 | Tipo    | Default | Req. | Descripción                                | Ejemplo                     |
| ------------------------ | ------- | ------- | ---- | ------------------------------------------ | --------------------------- |
| `RATE_LIMIT_TTL_SECONDS` | int > 0 | `60`    | no   | Ventana por IP. `/health` no tiene límite. | `RATE_LIMIT_TTL_SECONDS=60` |
| `RATE_LIMIT_MAX`         | int > 0 | `600`   | no   | Peticiones por ventana.                    | `RATE_LIMIT_MAX=600`        |

## 5. Importación CSV

| Variable                     | Tipo    | Default           | Req. | Descripción                                                              | Ejemplo                          |
| ---------------------------- | ------- | ----------------- | ---- | ------------------------------------------------------------------------ | -------------------------------- |
| `IMPORT_MAX_BYTES`           | int > 0 | `5242880` (5 MiB) | no   | Tope de bytes del archivo. Por encima: **413**.                          | `IMPORT_MAX_BYTES=5242880`       |
| `IMPORT_MAX_ROWS`            | int > 0 | `20000`           | no   | Tope de filas por importación. Por encima: **413**.                      | `IMPORT_MAX_ROWS=20000`          |
| `IMPORT_MAX_REPORTED_ERRORS` | int > 0 | `200`             | no   | Errores de fila incluidos en el reporte (el conteo `failed` es el real). | `IMPORT_MAX_REPORTED_ERRORS=200` |

## 6. Integraciones salientes (eventos hacia content y auditoría)

Dos puertos: **eventos** (el CRM emite hechos de negocio al motor de reglas de content, que decide a quién avisar; ver [implementación §8](./implementacion.md#8-eventos-de-negocio-y-motor-de-reglas-de-content)) y **audit** (eventos de auditoría). La conexión con content se configura con las variables históricas `NOTIFIER_*` (misma URL y misma clave M2M).

| Variable                 | Tipo                      | Default                    | Req.                 | Descripción                                                                                                              | Ejemplo                                                               |
| ------------------------ | ------------------------- | -------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `NOTIFIER_ADAPTER`       | `none` \| `log` \| `http` | `log`                      | no                   | `none`: descarta. `log`: escribe en el log. `http`: `PUT/POST` a content.                                                | `NOTIFIER_ADAPTER=http`                                               |
| `NOTIFIER_URL`           | URL                       | —                          | condicional (`http`) | URL de content terminada en `/internal/messages` (de ahí se deriva la base `<origen>/api/content/v1`).                   | `NOTIFIER_URL=http://localhost:3004/api/content/v1/internal/messages` |
| `NOTIFIER_API_KEY`       | string                    | —                          | condicional (`http`) | Clave M2M en claro que content tiene hasheada.                                                                           | `NOTIFIER_API_KEY=<CLAVE_DE_SERVICIO>`                                |
| `CONTENT_EVENTS_ENABLED` | boolean                   | `true`                     | no                   | `false`: no declara ni emite eventos (el CRM no avisa nada). Con `true` rige `NOTIFIER_ADAPTER`.                         | `CONTENT_EVENTS_ENABLED=true`                                         |
| `CONTENT_EVENTS_URL`     | URL                       | derivada de `NOTIFIER_URL` | no                   | Base de la API de content (`<origen>/api/content/v1`). Obligatoria si `NOTIFIER_URL` no termina en `/internal/messages`. | `CONTENT_EVENTS_URL=http://localhost:3004/api/content/v1`             |
| `AUDIT_ADAPTER`          | `none` \| `log` \| `http` | `log`                      | no                   | `http`: `POST` a admin.                                                                                                  | `AUDIT_ADAPTER=http`                                                  |
| `AUDIT_URL`              | URL                       | —                          | condicional (`http`) | Endpoint **completo** de admin: `<origen>/api/admin/v1/internal/audit-events`.                                           | `AUDIT_URL=http://localhost:3002/api/admin/v1/internal/audit-events`  |
| `AUDIT_API_KEY`          | string                    | —                          | condicional (`http`) | Clave M2M en claro que admin tiene hasheada con el id `crm`.                                                             | `AUDIT_API_KEY=<CLAVE_DE_SERVICIO>`                                   |
| `INTEGRATION_TIMEOUT_MS` | int > 0                   | `3000`                     | no                   | Timeout de cada entrega HTTP.                                                                                            | `INTEGRATION_TIMEOUT_MS=3000`                                         |

Si `*_ADAPTER=http` y falta la URL o la clave: `NOTIFIER_ADAPTER=http requiere NOTIFIER_URL y NOTIFIER_API_KEY` (idem `AUDIT_`).

**`NOTIFIER_APP_URL` se retiró**: los enlaces a pantallas (`/crm/deals/{{resource.id}}`) los define la acción de cada regla en content-web. La variable, si sigue puesta, se ignora.

**Alias de fuente en content.** El `source` de los eventos es el id M2M del CRM en `SERVICE_API_KEYS` de content (`crm-bff` en k8s). Para que emita y declare `crm.*`, content necesita `EVENT_SOURCE_ALIASES=crm-bff=crm` (con el id `crm`, que usa `.env.template`, no hace falta alias).

## 7. Outbox y tareas programadas

Las entregas de auditoría se escriben primero en la tabla `outbox_event` y los eventos del motor de reglas en `event_outbox` (tabla propia, lock propio; las réplicas anteriores no la leen), y un worker las envía con reintentos y backoff. Un advisory lock de Postgres evita que dos réplicas procesen el mismo lote.

| Variable                     | Tipo    | Default | Req. | Descripción                                                                                                                       | Ejemplo                         |
| ---------------------------- | ------- | ------- | ---- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `OUTBOX_POLL_SECONDS`        | int ≥ 0 | `15`    | no   | Período del worker del outbox. `0` lo desactiva.                                                                                  | `OUTBOX_POLL_SECONDS=15`        |
| `OUTBOX_MAX_ATTEMPTS`        | int ≥ 1 | `8`     | no   | Intentos antes de marcar la fila como `DEAD`. Los 4xx de contrato (salvo 401/403/404/408/429) son permanentes y no se reintentan. | `OUTBOX_MAX_ATTEMPTS=8`         |
| `OUTBOX_PURGE_SECONDS`       | int ≥ 0 | `3600`  | no   | Período de la purga del outbox. `0` la desactiva.                                                                                 | `OUTBOX_PURGE_SECONDS=3600`     |
| `OUTBOX_SENT_RETENTION_DAYS` | int ≥ 0 | `7`     | no   | Días que se conservan las filas `SENT`. `0` = no purgar ese estado.                                                               | `OUTBOX_SENT_RETENTION_DAYS=7`  |
| `OUTBOX_DEAD_RETENTION_DAYS` | int ≥ 0 | `30`    | no   | Días que se conservan las filas `DEAD` (diagnóstico). `0` = no purgar.                                                            | `OUTBOX_DEAD_RETENTION_DAYS=30` |
| `OVERDUE_SCAN_SECONDS`       | int ≥ 0 | `300`   | no   | Período del escaneo de actividades vencidas (notifica al owner una vez). `0` lo desactiva.                                        | `OVERDUE_SCAN_SECONDS=300`      |

Estados del outbox: `PENDING`, `SENT`, `DEAD`.

## 8. Ejemplo de entorno de desarrollo (sin credenciales reales)

```env
NODE_ENV=development
PORT=3003
DATABASE_URL=postgresql://<usuario>:<clave>@localhost:5432/konnectere_crm
SESSION_STRATEGY=redis
REDIS_URL=redis://localhost:6379
NOTIFIER_ADAPTER=http
NOTIFIER_URL=http://localhost:3004/api/content/v1/internal/messages
NOTIFIER_API_KEY=<CLAVE_DE_SERVICIO>
CONTENT_EVENTS_ENABLED=true
AUDIT_ADAPTER=http
AUDIT_URL=http://localhost:3002/api/admin/v1/internal/audit-events
AUDIT_API_KEY=<CLAVE_DE_SERVICIO>
```

## 9. Adaptadores y puntos de extensión

| Punto       | Opciones              | Destino                                                                                | Notas                                                                                                               |
| ----------- | --------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Eventos** | `none`, `log`, `http` | `konnectere-content` `PUT /internal/events/definitions` y `POST /internal/events/emit` | Idempotencia por `Idempotency-Key` = `<evento>:<id>:<versión>`. Cabeceras: `x-source-service: crm`, `x-request-id`. |
| **Audit**   | `none`, `log`, `http` | `konnectere-admin-bff` `POST /internal/audit-events`                                   | Idempotente por `Idempotency-Key`. Eventos `crm.<entidad>.<acción>`.                                                |
| **Sesión**  | `redis`, `jwt`        | Mismo store que auth-bff                                                               | —                                                                                                                   |
| **IdP**     | —                     | No aplica: el CRM sólo lee la sesión.                                                  | —                                                                                                                   |
| **FCM**     | —                     | No aplica a este BFF.                                                                  | —                                                                                                                   |

Política de reintentos del adaptador HTTP: los 5xx, errores de red, `401`, `403`, `404`, `408` y `429` son reintentables (401/403/404 suelen ser URL o API key mal configuradas: el evento espera con backoff hasta `OUTBOX_MAX_ATTEMPTS` y se entrega cuando se corrige); el resto de 4xx son permanentes (la fila pasa a `DEAD` sin reintentos).

## 10. Build args de la imagen

| Build arg      | Default   | Descripción                                                                                                                                                                             |
| -------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_VERSION` | `24`      | Imagen base.                                                                                                                                                                            |
| `PNPM_VERSION` | `12.29.0` | pnpm del build.                                                                                                                                                                         |
| `MODULE_ID`    | `crm`     | Usado por el `HEALTHCHECK` (`/api/<MODULE_ID>/v1/health`).                                                                                                                              |
| `WITH_FCM`     | `false`   | Instala las dependencias opcionales (hoy solo las de OpenTelemetry).                                                                                                                    |
| `WITH_OTEL`    | `false`   | Incluye `@opentelemetry/*` para poder arrancar con `OTEL_ENABLED=true` ([observabilidad](https://github.com/konnectere/konnectere-platform/blob/develop/docs/guide/observabilidad.md)). |

Token para dependencias privadas: `NPM_TOKEN` como secret de build. No queda en la imagen.

## 11. Auditoría de datos y eventos (opcional)

Además del puerto `audit` de la sección 6 (eventos de dominio `crm.<entidad>.<acción>`, que **sigue igual**), el CRM participa en el ecosistema de auditoría (guía maestra: `konnectere-platform/docs/guia/guia-implementacion.md#auditoría-eventos-datos-y-logs`): auditoría de datos antes/después por trigger y el evento `PERMISSION_DENIED`. Todo es opcional: sin variables el CRM no depende de otro servicio ni deja de arrancar. La correlación entre capas es el `traceId` (`X-Request-Id`).

| Variable                                                       | Default                                           | Descripción                                                                                                                                           |
| -------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SERVICE_API_KEYS`                                             | vacío                                             | `id:sha256hex[,..]`. Autoriza la API interna M2M (hoy solo `/internal/data-audit/*`); sin ella responde 401. Debe incluir la clave de `admin-bff`.    |
| `DATA_AUDIT_ENABLED`                                           | `true` fuera de producción, `false` en producción | Registra el interceptor de contexto y monta `/internal/data-audit/*`. **En producción hay que habilitarla** (con la migración `data_audit` aplicada). |
| `AUDIT_SOURCE_ID`                                              | `SERVICE_NAME` o `bff`                            | Id de esta fuente en admin-bff (`crm-bff` en el ConfigMap).                                                                                           |
| `DATA_AUDIT_ANCHOR_INTERVAL_MS`                                | `3600000`                                         | Cada cuánto se crea el ancla global de la cadena; `0` lo desactiva. Seguro con varias réplicas (lock consultivo).                                     |
| `DATA_AUDIT_RELAY_ENABLED` / `_URL` / `_API_KEY`               | `false` / vacío / vacío                           | Relay de cambios a `http://<admin-bff>/api/admin/v1/internal/data-changes`; exige URL. La clave va en el Secret (hash en admin-bff con id `crm-bff`). |
| `DATA_AUDIT_RELAY_INTERVAL_MS` / `_BATCH_SIZE` / `_TIMEOUT_MS` | `5000` / `200` / `5000`                           | Cadencia, lote y timeout.                                                                                                                             |
| `AUDIT_EVENTS_ENABLED` / `_INGEST_URL` / `_API_KEY`            | `false` / vacío / vacío                           | Outbox de eventos (`PERMISSION_DENIED`) a `http://<admin-bff>/api/admin/v1/internal/audit-events`; exige URL.                                         |
| `AUDIT_EVENTS_INTERVAL_MS` / `_MAX_ATTEMPTS` / `_TIMEOUT_MS`   | `5000` / `10` / `3000`                            | Cadencia del despachador, intentos antes de `dead` y timeout.                                                                                         |

Un booleano inválido hace fallar el arranque; una configuración incompleta (p. ej. relay habilitado sin URL) deja un aviso en el log y desactiva esa pieza.

### 11.1 Tablas con auditoría de datos

`company`, `contact`, `pipeline`, `stage`, `deal`, `activity` y `tag`. No se auditan `outbox_event` (cola técnica) ni las tablas implícitas de etiquetas (`_CompanyToTag`, `_ContactToTag`, `_DealToTag`: sin clave propia). Por trigger, cada cambio queda en `data_audit_log` (append-only) con `old_data`/`new_data` (solo columnas cambiadas), actor (`user:<userId>`), motivo (`X-Change-Reason` o campo `reason`), `traceId`, IP enmascarada y user-agent resumido. El borrado lógico (`deletedAt`) aparece como una actualización.

- **Convivencia con las columnas propias:** el esquema ya tenía `createdAt`, `createdBy`, `updatedAt`, `updatedBy` y `version` (concurrencia optimista) en camelCase. La auditoría agrega **columnas nuevas en snake_case** (`created_at`, `created_by`, `last_changed_at`, `last_changed_by`, `changed_reason`, `aud_version`, `checksum`, `change_signature`) que conviven sin tocar las propias; en `schema.prisma` las dos primeras figuran como `auditCreatedAt` y `auditCreatedBy`. `version` (concurrencia) y `aud_version` (auditoría) son independientes.
- **Volátiles:** `updatedAt` en todas las tablas y `activity.overdueNotifiedAt` no generan versión por sí solos cuando el cambio lo hace el sistema (sin actor), p. ej. el aviso de actividades vencidas.
- **Redacción:** no hay columnas secretas; el trigger igualmente oculta cualquier `*_hash`, `*secret*`, `password*` o `token*` que se agregue.
- Los datos personales (email, teléfono) **sí** quedan en el log: es parte del antes/después. Aplicar la retención de la guía maestra (`fn_knx_data_audit_purge`) según la política de datos.

### 11.2 Evento PERMISSION_DENIED

Un 403 de `PermissionsGuard` (falta de permiso en un handler) emite `PERMISSION_DENIED` (`outcome: denied`, actor, recurso `METHOD /ruta`, permisos requeridos, traza, IP enmascarada) al outbox `audit_event_outbox`, que se entrega a admin-bff con `AUDIT_EVENTS_*`. Es best-effort: un fallo nunca cambia la respuesta. El 403 de CSRF no lo emite `PermissionsGuard`: lo resuelve `CsrfGuardExceptInternal` (subclase de `CsrfGuard`), que emite `CSRF_REJECTED`.
