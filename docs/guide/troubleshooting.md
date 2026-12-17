# Troubleshooting de konnectere-crm-bff

Errores reales con su causa en el código. Mensajes tal como salen del proceso o de la API.

## A. El proceso no arranca

| Mensaje                                                          | Causa                                     | Solución                                         |
| ---------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------ |
| `SESSION_STRATEGY=redis requiere REDIS_URL`                      | Sesiones Redis sin URL.                   | Definir `REDIS_URL`.                             |
| `SESSION_STRATEGY=jwt requiere SESSION_JWT_KEYS`                 | Modo JWT sin claves.                      | Copiar las claves de auth-bff.                   |
| `SESSION_JWT_KEYS debe tener el formato kid:secret[,kid:secret]` | Formato inválido.                         | Usar `kid:secreto`.                              |
| `NOTIFIER_ADAPTER=http requiere NOTIFIER_URL y NOTIFIER_API_KEY` | Adaptador HTTP sin URL o clave.           | Completar ambas (la clave no puede estar vacía). |
| `AUDIT_ADAPTER=http requiere AUDIT_URL y AUDIT_API_KEY`          | Idem para auditoría.                      | Completar ambas.                                 |
| `Configuración inválida: NOTIFIER_URL: Invalid URL`              | URL sin esquema.                          | Usar `http(s)://host:puerto/<ruta>`.             |
| `Configuración inválida: NOTIFIER_ADAPTER: ...`                  | Valor distinto de `none`, `log` o `http`. | Corregir el valor.                               |

## B. Sesión, CSRF y permisos

| Respuesta                        | Causa                                                                                                       | Solución                                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `401 Sesión requerida`           | No llega la cookie `knx_sid`.                                                                               | Iniciar sesión en auth-bff y usar el mismo origen (proxy) o `credentials: 'include'`.                                      |
| `401 Sesión inválida o expirada` | El `sid` no está en el store de este BFF: otro `REDIS_URL`, otra `SESSION_STRATEGY` o claves JWE distintas. | Alinear la configuración con auth-bff.                                                                                     |
| `403 Token CSRF inválido`        | Escritura sin `X-CSRF-Token`, o distinto de `knx_csrf`.                                                     | Enviar el header con el valor de la cookie `knx_csrf`. Aplica también a `POST /contacts/import`.                           |
| `403 Permisos insuficientes`     | El rol no tiene ninguno de los permisos del endpoint.                                                       | Revisar la sesión (`GET /api/auth/v1/session`). Los `GET /pipelines` aceptan `crm:deals.read` **o** `crm:pipelines.write`. |
| `403` en `GET /tags`             | `GET /tags` requiere `contacts.read`, `companies.read` **o** `deals.read`; sin ninguno, 403.                | Dar al menos uno de ellos.                                                                                                 |

## C. Concurrencia y versiones

| Respuesta                                                               | Causa                                                                   | Solución                                                                                   |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `428 Falta la versión esperada: enviar If-Match o el campo version`     | Una edición no envió versión.                                           | Enviar `If-Match: "<versión>"` (o `version` en el body). La versión sale del último `GET`. |
| `409 El contacto fue modificado por otro usuario; recargue y reintente` | Otra operación cambió el registro (esperado con dos usuarios editando). | Recargar el registro y reaplicar el cambio.                                                |
| `400 If-Match inválido (se espera la versión del registro)`             | `If-Match` con texto no numérico.                                       | Enviar sólo el número, `"n"` o `W/"n"`.                                                    |
| `400 If-Match y version del cuerpo no coinciden`                        | Header y body con versiones distintas.                                  | Enviar una sola, o la misma en ambos.                                                      |
| `409`/`428` en un `DELETE` de contacto, empresa, deal o actividad       | `If-Match` falta (428) o no coincide (409).                             | Enviar `If-Match: "<versión>"` con la versión actual del registro.                         |

## D. Datos y validación

| Respuesta                                                                                                                                    | Causa                                                | Solución                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `409 Ya existe un contacto con ese email`                                                                                                    | Email ya usado por un contacto activo.               | Buscar el contacto con `GET /contacts?q=<email>` y editarlo. Si el email pertenece a un contacto **borrado**, el alta lo restaura (comportamiento del servicio). |
| `409 Ya existe una etiqueta con ese nombre`                                                                                                  | Nombre de etiqueta repetido.                         | Reutilizar la existente.                                                                                                                                         |
| `422 La empresa indicada no existe` / `El contacto indicado no existe` / `El deal indicado no existe` / `Alguna etiqueta indicada no existe` | Referencia a un registro inexistente o borrado.      | Verificar el id.                                                                                                                                                 |
| `422 No hay un pipeline configurado` al crear un deal                                                                                        | No hay pipelines activos.                            | Crear un pipeline (`POST /pipelines`) o correr `pnpm db:seed` en desarrollo.                                                                                     |
| `422 La etapa indicada no existe en el pipeline`                                                                                             | `stageId` de otro pipeline o borrado.                | Usar una etapa del pipeline del deal.                                                                                                                            |
| `422 stageIds debe contener exactamente las etapas del pipeline`                                                                             | El reordenamiento omitió o repitió etapas.           | Enviar todas las etapas una vez.                                                                                                                                 |
| `404 No hay pipelines configurados` en `GET /deals/board`                                                                                    | No hay pipelines.                                    | Crear un pipeline.                                                                                                                                               |
| `GET /dashboard` devuelve `pipeline: null`                                                                                                   | No hay pipelines o el `pipelineId` no existe.        | Verificar el id. Es el esqueleto vacío esperado.                                                                                                                 |
| `409 El pipeline tiene deals; muévalos antes de eliminarlo`                                                                                  | Borrar un pipeline con deals.                        | Mover los deals a otro pipeline.                                                                                                                                 |
| `409 La etapa tiene deals; muévalos antes de eliminarla`                                                                                     | Borrar una etapa ocupada.                            | Mover los deals primero.                                                                                                                                         |
| `409 No se puede eliminar la única etapa`                                                                                                    | Última etapa de un pipeline.                         | Agregar otra antes.                                                                                                                                              |
| `400 sort inválido; permitidos: ...`                                                                                                         | Campo de orden fuera de la lista blanca del recurso. | Usar uno de los campos que lista el mensaje.                                                                                                                     |
| `400 cursor inválido`                                                                                                                        | Cursor alterado o de otro listado.                   | Usar el `nextCursor` del mismo endpoint.                                                                                                                         |
| `400 monto inválido (hasta 16 enteros y 2 decimales)`                                                                                        | Monto con más decimales o formato.                   | Enviar string decimal con punto, por ejemplo `"1500.50"`.                                                                                                        |
| `400 moneda ISO 4217 inválida`                                                                                                               | Código de moneda desconocido.                        | Usar un código ISO de 3 letras (`USD`, `PYG`).                                                                                                                   |

## E. Importación y exportación CSV

| Respuesta o síntoma                          | Causa                                                    | Solución                                                                                                                                |
| -------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `415 Content-Type debe ser text/csv`         | Se envió JSON u otro tipo.                               | Enviar el cuerpo con `Content-Type: text/csv`.                                                                                          |
| `413 El archivo supera N bytes`              | Supera `IMPORT_MAX_BYTES` (5 MiB por defecto).           | Partir el archivo o subir el tope con criterio.                                                                                         |
| `413 Máximo N filas por importación`         | Supera `IMPORT_MAX_ROWS` (20000).                        | Partir el archivo.                                                                                                                      |
| Todas las filas con error `name` o `email`   | Encabezados no reconocidos.                              | Usar `name,email,phone,jobTitle,company,tags` o los alias en español (`nombre`, `correo`, `telefono`, `cargo`, `empresa`, `etiquetas`). |
| `errorsTruncated: true`                      | Hubo más errores que `IMPORT_MAX_REPORTED_ERRORS` (200). | Usar `failed` como conteo real y corregir por lotes.                                                                                    |
| Celdas con `'` al inicio en el CSV exportado | Protección contra inyección de fórmulas (`= + - @`).     | Es intencional.                                                                                                                         |

## F. Notificaciones y auditoría (outbox)

El CRM escribe cada notificación o evento de auditoría en `outbox_event` **en la misma transacción** que la operación. Si la entrega falla, el worker reintenta. Para diagnosticar, consultar la tabla:

```sql
SELECT kind, status, attempts, "lastError", "nextAttemptAt"
FROM outbox_event
ORDER BY "createdAt" DESC
LIMIT 20;
```

| Síntoma                                                              | Causa                                                                                                                                                            | Solución                                                                                               |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Los avisos no llegan a content, pero no hay error en el CRM          | `NOTIFIER_ADAPTER=log` (sólo escribe en el log), `none` (descarta) o `CONTENT_EVENTS_ENABLED=false`.                                                             | Poner `NOTIFIER_ADAPTER=http` con URL y clave, y `CONTENT_EVENTS_ENABLED=true`.                        |
| El evento llega a content pero nadie recibe el aviso                 | El evento está en `NO_RULES`: no hay una regla activa que coincida (o la regla excluye al actor).                                                                | Crear/activar la regla en content-web (Eventos -> Reglas de este evento) y mirar _Ejecuciones_.        |
| Filas `DEAD` en `event_outbox` con `HTTP 403` (`/internal/events/*`) | El id M2M del CRM no tiene el prefijo `crm.` (falta `EVENT_SOURCE_ALIASES=crm-bff=crm` en content) o el evento es de otro source.                                | Alinear el alias en content. Los 401/403/404 se reintentan hasta `OUTBOX_MAX_ATTEMPTS`.                |
| El log dice `declaración de eventos falló`                           | Content caído, versión anterior sin el motor (404) o clave inválida. Reintenta solo (8 intentos); el CRM funciona igual.                                         | Desplegar content con el motor y reiniciar el CRM para volver a declarar.                              |
| Filas en `DEAD` con `lastError` `HTTP 404`                           | `NOTIFIER_URL`/`CONTENT_EVENTS_URL` con una ruta equivocada (la base debe ser `<origen>/api/content/v1`). Un 4xx de contrato es **permanente**: no se reintenta. | Corregir la URL y reencolar (actualizar `status` a `PENDING` y `nextAttemptAt` a ahora, con criterio). |
| Filas en `DEAD` con `lastError` `HTTP 401`                           | `NOTIFIER_API_KEY` o `AUDIT_API_KEY` no coincide con el hash del destino (o el id `crm` no está en su `SERVICE_API_KEYS`).                                       | Alinear la clave con el destino.                                                                       |
| Filas en `PENDING` que no avanzan                                    | Destino caído (5xx o red) o `OUTBOX_POLL_SECONDS=0`.                                                                                                             | Revisar el destino y `OUTBOX_POLL_SECONDS`. El worker reintenta con backoff.                           |
| Auditoría ausente en admin                                           | `AUDIT_ADAPTER` distinto de `http`, o `AUDIT_URL` sin `/api/admin/v1/internal/audit-events`.                                                                     | Corregir la configuración.                                                                             |
| Filas `SENT` que se acumulan                                         | No hay job de retención del outbox.                                                                                                                              | Ver "Inconsistencias" (punto 3).                                                                       |

## G. Actividades vencidas

| Síntoma                                                      | Causa                                                                                                                                                                        | Solución                                                                                |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| No llega el aviso de actividad vencida                       | No hay regla por defecto para `crm.activity.overdue` en content, `OVERDUE_SCAN_SECONDS=0`, o la actividad es `system: true` (no se avisa), o ya tiene `overdue_notified_at`. | Revisar la configuración y los campos de la actividad. Es un aviso único por actividad. |
| `overdueActivities` del dashboard no coincide con el listado | El dashboard cuenta sólo actividades **no automáticas** y sin completar con `dueAt` anterior a ahora. El listado con `system` incluye automáticas.                           | Usar `system=false` en el listado para comparar.                                        |

## H. Base de datos y migraciones

| Mensaje o síntoma                                                         | Causa                                                  | Solución                                                                                  |
| ------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `permission denied to create extension "pg_trgm"`                         | La migración crea `pg_trgm` y el rol no tiene permiso. | Instalar la extensión con un rol privilegiado o concederle el permiso, y volver a migrar. |
| `P1001 Can't reach database server`                                       | `DATABASE_URL` mal formada o base inaccesible.         | Verificar host, puerto y credenciales.                                                    |
| Migración fallida por checksum                                            | Migración editada tras aplicarse.                      | No editarla. Corregir `_prisma_migrations` sin resetear la base.                          |
| `pnpm db:seed` → `El seed de datos demo no corre con NODE_ENV=production` | Intencional.                                           | Sembrar sólo en desarrollo.                                                               |
| Búsqueda `q` lenta                                                        | Faltan índices trigram o `pg_trgm` no está instalada.  | Verificar la extensión y los índices GIN de `contact` (nombre y email).                   |

## I. Health y despliegue

| Síntoma                                      | Causa                                                             | Solución                                                                           |
| -------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `/health/ready` en `503` con `postgres`      | Base inaccesible.                                                 | Revisar `DATABASE_URL`, el Secret y la NetworkPolicy.                              |
| `/health/ready` en `503` con `redis`         | Redis inaccesible (cuando hay cliente).                           | Revisar `REDIS_URL` y la red.                                                      |
| `Job` de migración en `Error`                | La migración falló. El Deployment **no** se actualiza (ADR 0013). | `kubectl logs job/konnectere-crm-bff-migrate`, corregir y redeployar.              |
| `pnpm install` → 401/403 sobre `@josepanz/*` | Falta token `read:packages`.                                      | `env "npm_config_//npm.pkg.github.com/:_authToken=$(gh auth token)" pnpm install`. |
| `host.docker.internal` no resuelve (Linux)   | Alias no definido.                                                | `extra_hosts: ["host.docker.internal:host-gateway"]`.                              |

## J. Auditoría de datos y eventos

| Síntoma                                                                    | Causa                                                                                                      | Solución                                                                                                                                          |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `relation "data_audit_log" does not exist` o 500 en `/internal/data-audit` | Falta la migración `*_data_audit`                                                                          | `pnpm db:migrate` / revisar el Job de migración                                                                                                   |
| `/internal/data-audit` responde 404                                        | `DATA_AUDIT_ENABLED=false` (default en producción)                                                         | Habilitarla                                                                                                                                       |
| `/internal/data-audit` responde 401                                        | Falta `X-Api-Key` o `SERVICE_API_KEYS` está vacío                                                          | Definir `admin-bff:<sha256>`; calcular con `printf '%s' "$KEY" \| sha256sum`                                                                      |
| Los cambios quedan con actor `system:<app>`                                | Escritura fuera de una request o sin esperar la operación dentro del contexto                              | `withAuditContext` en jobs; ver implementacion.md 7.1                                                                                             |
| `POST /internal/data-audit/verify` responde 403 `Token CSRF inválido`      | `CsrfGuard` como `APP_GUARD` global no respeta las rutas M2M                                               | Ya resuelto con `CsrfGuardExceptInternal` (exceptúa `/internal/*`); si se reemplaza el guard, mantener la excepción                               |
| El motivo llega con caracteres rotos (`Ã³`)                                | Los headers HTTP son latin1: `X-Change-Reason` solo admite ASCII                                           | Enviar el motivo en el campo `reason` del cuerpo (UTF-8) o sin tildes en el header                                                                |
| El aviso de vencidas no genera versión de `activity`                       | `overdueNotifiedAt` y `updatedAt` son volátiles sin actor                                                  | Es intencional                                                                                                                                    |
| `created_by` y `createdBy` difieren                                        | Son columnas distintas: `createdBy` es el del CRM (userId) y `created_by` el de la auditoría (`user:<id>`) | Es intencional                                                                                                                                    |
| No llegan cambios o eventos a admin-bff                                    | Relay/eventos apagados, sin URL o sin clave (401), o transacción larga abierta                             | Revisar avisos de arranque y `audit_event_outbox` (`dead = true` tras `AUDIT_EVENTS_MAX_ATTEMPTS`: corregir y poner `dead = false, attempts = 0`) |
| `verify` devuelve `LIVE_ROW_MISMATCH` o `ANCHOR_MISMATCH`                  | Fila modificada sin pasar por el trigger o filas del log borradas                                          | Investigar; restaurar desde backup                                                                                                                |
| `data_audit_log es append-only`                                            | `UPDATE`/`DELETE`/`TRUNCATE` del log                                                                       | Esperado; purgar solo con `fn_knx_data_audit_purge`                                                                                               |

## Inconsistencias y bugs detectados (no corregidos)

1. **Etiquetas sin paginación con tope silencioso.** `GET /tags` devuelve como máximo 500 registros (`take: 500`), sin `nextCursor` ni aviso. Con más de 500 etiquetas, el resto no aparece en la UI.
2. **Reglas de versión distintas entre edición y borrado.** Las ediciones exigen versión (428 si falta), pero `DELETE` la acepta opcional. Es una decisión, pero no está escrita en el README y puede sorprender a un cliente que espera el mismo contrato.
3. **Outbox sin retención.** `outbox_event` no tiene job de limpieza: las filas `SENT` y `DEAD` se acumulan. Además, las `DEAD` no tienen alerta asociada.
4. **Error de configuración de URL ahorra reintentos pero se pierde.** Un `404` por ruta mal configurada es permanente y deja la fila en `DEAD` de inmediato. No hay validación de la URL al arrancar (sólo el formato).
5. **Permiso compuesto en `GET /pipelines`.** Cualquiera de `deals.read` o `pipelines.write` puede listar pipelines y etapas; esto está bien para el tablero, pero conviene confirmarlo como diseño.
