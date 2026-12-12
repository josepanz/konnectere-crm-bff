# Arquitectura

- Konnectere es un polyrepo: cada repo es independiente y se integra por paquetes npm versionados.
- Un MFE exporta un manifest `KonnectereModule` (paquete `@konnectere/contracts`). El shell lo importa en build-time;
  el modo Module Federation es opcional y usa el mismo contrato (`./module` con default export `KonnectereModule`).
- Cada MFE tiene su propio BFF NestJS. No existe BFF del shell.
- Rutas de API: `/api/<modulo>/v1/...`. Errores en `application/problem+json` (RFC 9457). Correlación con `X-Request-Id`.
- Auth: OIDC; la sesión vive en Redis tras la cookie httpOnly `knx_sid`. El token nunca llega al browser.
  CSRF double-submit: cookie `knx_csrf` + header `X-CSRF-Token` en métodos no seguros.
- Permisos con formato `<modulo>:<recurso>.<accion>` (claims del IdP y/o base de datos, ver ADR 0005); `platform:admin` es superpermiso.
- Dependencias entre capas: UI (`@konnectere/ui`) <- MFE <- shell. Un MFE nunca importa de otro MFE.
- Toda respuesta lleva `X-Service-Version` (versión del `package.json`): se agrega con `serviceVersionMiddleware`
  de `@konnectere/bff-kit` en `configureApp`. No reimplementar a mano.

## Reglas de dominio: crm-bff

- Puerto 3003, prefijo `/api/crm/v1`. Es el dominio de ejemplo (ERP/CRM): empresas, contactos, deals con pipelines configurables, actividades, etiquetas, dashboard e import/export CSV.
- Guards globales en orden: `ThrottlerGuard`, `SessionGuard`, `CsrfGuard`, `PermissionsGuard` (`@RequirePermissions` por handler, formato `crm:<recurso>.<accion>`).
- Concurrencia optimista: `PATCH` exige `If-Match: "<version>"` o `version` en el cuerpo (`409` si cambió, `428` si falta, `400` si difieren); cada escritura incrementa `version`.
- Paginación por cursor; el import/export CSV es por streaming, sin cargar todo en memoria.
- Integraciones opcionales (`NotifierPort` hacia content, `AuditPort` hacia admin-bff) detrás de puertos y de un outbox (`outbox_event`): nunca rompen la operación de negocio. Entrega con `X-Api-Key` e `Idempotency-Key`; el worker corre bajo `pg_try_advisory_xact_lock` (una sola réplica); un 4xx de contrato o superar `OUTBOX_MAX_ATTEMPTS` deja el evento `DEAD`.
- Persistencia: Prisma 7 + Postgres (`konnectere_crm`); escrituras multi-tabla en transacción.
