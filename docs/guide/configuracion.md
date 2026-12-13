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

## 6. Integraciones salientes (notifier y auditoría)

Dos puertos: **notifier** (notificaciones in-app a usuarios) y **audit** (eventos de auditoría). Cada uno elige adaptador con su variable `*_ADAPTER`.

| Variable                 | Tipo                      | Default                 | Req.                 | Descripción                                                                    | Ejemplo                                                               |
| ------------------------ | ------------------------- | ----------------------- | -------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `NOTIFIER_ADAPTER`       | `none` \| `log` \| `http` | `log`                   | no                   | `none`: descarta. `log`: escribe en el log. `http`: `POST` a content.          | `NOTIFIER_ADAPTER=http`                                               |
| `NOTIFIER_URL`           | URL                       | —                       | condicional (`http`) | Endpoint **completo** de content: `<origen>/api/content/v1/internal/messages`. | `NOTIFIER_URL=http://localhost:3004/api/content/v1/internal/messages` |
| `NOTIFIER_API_KEY`       | string                    | —                       | condicional (`http`) | Clave M2M en claro que content tiene hasheada.                                 | `NOTIFIER_API_KEY=<CLAVE_DE_SERVICIO>`                                |
| `NOTIFIER_APP_URL`       | URL                       | `http://localhost:5173` | no                   | Base para los `link` de las notificaciones (`/deals/<id>`).                    | `NOTIFIER_APP_URL=http://localhost:5173`                              |
| `AUDIT_ADAPTER`          | `none` \| `log` \| `http` | `log`                   | no                   | `http`: `POST` a admin.                                                        | `AUDIT_ADAPTER=http`                                                  |
| `AUDIT_URL`              | URL                       | —                       | condicional (`http`) | Endpoint **completo** de admin: `<origen>/api/admin/v1/internal/audit-events`. | `AUDIT_URL=http://localhost:3002/api/admin/v1/internal/audit-events`  |
| `AUDIT_API_KEY`          | string                    | —                       | condicional (`http`) | Clave M2M en claro que admin tiene hasheada con el id `crm`.                   | `AUDIT_API_KEY=<CLAVE_DE_SERVICIO>`                                   |
| `INTEGRATION_TIMEOUT_MS` | int > 0                   | `3000`                  | no                   | Timeout de cada entrega HTTP.                                                  | `INTEGRATION_TIMEOUT_MS=3000`                                         |

Si `*_ADAPTER=http` y falta la URL o la clave: `NOTIFIER_ADAPTER=http requiere NOTIFIER_URL y NOTIFIER_API_KEY` (idem `AUDIT_`).

## 7. Outbox y tareas programadas

Las entregas de notificación y auditoría se escriben primero en la tabla `outbox_event` (dentro de la misma operación) y un worker las envía con reintentos y backoff. Un advisory lock de Postgres evita que dos réplicas procesen el mismo lote.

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
NOTIFIER_APP_URL=http://localhost:5173
AUDIT_ADAPTER=http
AUDIT_URL=http://localhost:3002/api/admin/v1/internal/audit-events
AUDIT_API_KEY=<CLAVE_DE_SERVICIO>
```

## 9. Adaptadores y puntos de extensión

| Punto        | Opciones              | Destino                                                        | Notas                                                                                                                               |
| ------------ | --------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Notifier** | `none`, `log`, `http` | `konnectere-content` `POST /internal/messages` (canal `inbox`) | Idempotencia por clave determinística (`crm.deal-assigned:<id>:<versión>`). Cabeceras: `x-source-service: crm`, `x-user-reference`. |
| **Audit**    | `none`, `log`, `http` | `konnectere-admin-bff` `POST /internal/audit-events`           | Idempotente por `Idempotency-Key`. Eventos `crm.<entidad>.<acción>`.                                                                |
| **Sesión**   | `redis`, `jwt`        | Mismo store que auth-bff                                       | —                                                                                                                                   |
| **IdP**      | —                     | No aplica: el CRM sólo lee la sesión.                          | —                                                                                                                                   |
| **FCM**      | —                     | No aplica a este BFF.                                          | —                                                                                                                                   |

Política de reintentos del adaptador HTTP: los 5xx, errores de red, `401`, `403`, `404`, `408` y `429` son reintentables (401/403/404 suelen ser URL o API key mal configuradas: el evento espera con backoff hasta `OUTBOX_MAX_ATTEMPTS` y se entrega cuando se corrige); el resto de 4xx son permanentes (la fila pasa a `DEAD` sin reintentos).

## 10. Build args de la imagen

| Build arg      | Default   | Descripción                                                |
| -------------- | --------- | ---------------------------------------------------------- |
| `NODE_VERSION` | `24`      | Imagen base.                                               |
| `PNPM_VERSION` | `12.29.0` | pnpm del build.                                            |
| `MODULE_ID`    | `crm`     | Usado por el `HEALTHCHECK` (`/api/<MODULE_ID>/v1/health`). |
| `WITH_FCM`     | `false`   | Sin efecto en este BFF.                                    |

Token para dependencias privadas: `NPM_TOKEN` como secret de build. No queda en la imagen.
