# Endpoints de konnectere-crm-bff

Referencia de **todos** los endpoints HTTP, extraída de `src/*/*.controller.ts`, de los DTOs (`src/*/*.dto.ts`, `src/common/schemas.ts`, `src/common/pagination.ts`) y de los servicios (códigos de error). Total: **41 endpoints**: 39 de negocio y 2 de health.

## Convenciones comunes

| Tema                   | Regla (según el código)                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prefijo                | `/api/crm/v1` (`GLOBAL_PREFIX`).                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Autenticación          | **Global**: `SessionGuard`, `CsrfGuard` y `PermissionsGuard` como `APP_GUARD`. Todo endpoint exige cookie `knx_sid`, salvo `/health` y `/health/ready` (`@Public`).                                                                                                                                                                                                                                                                                                                     |
| CSRF                   | Métodos no seguros con sesión exigen un origen permitido (`Origin` del propio host o de `ALLOWED_ORIGINS`/`APP_BASE_URL`, o `Sec-Fetch-Site: same-origin`; si no, **403** `Origen de la solicitud no permitido`) y `X-CSRF-Token` = cookie CSRF (`__Host-knx_csrf` con `COOKIE_SECURE=true`, `knx_csrf` en http local). Sin él: **403** `Token CSRF inválido`. `/internal/*` (M2M) no lo exige.                                                                                         |
| Permisos               | `@RequirePermissions(...)` en modo **any**: basta uno de la lista. `platform:admin` satisface todo. Sin permiso: **403** `Permisos insuficientes`. Alcance por dueño en empresas, contactos, deals y actividades: sin `crm:<recurso>.read.all` solo se ven los registros propios (listados filtrados por el usuario de la sesión, `ownerId` ajeno ignorado, **404** por id); sin `crm:<recurso>.write.all` solo se modifican los propios (**404**) y asignar a otro usuario es **403**. |
| Errores                | `application/problem+json`. Validación Zod: **400** con `errors`.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Concurrencia optimista | Las escrituras de edición de `companies`, `contacts`, `deals`, `activities` y `pipelines` (`PATCH`, `PUT` de etapas) necesitan la **versión esperada**: header `If-Match: "<versión>"` (también acepta `W/"n"` o `n`) **o** campo `version` en el body. Si vienen ambos deben coincidir (**400**). Si no viene ninguno: **428** `Falta la versión esperada`. Si no coincide: **409** `El <entidad> fue modificado por otro usuario; recargue y reintente`.                              |
| `DELETE`               | `DELETE` de `companies`, `contacts`, `deals` y `activities` exige la versión (`If-Match`): sin ella **428**, si no coincide **409**. `DELETE` de pipelines, etapas y etiquetas no usa versión (los pipelines/etapas se protegen con un 409 si están en uso).                                                                                                                                                                                                                            |
| Soft delete            | Borrar marca `deletedAt`; el registro deja de aparecer y responde **404** (`... no encontrado`). Email de contacto restaurable (ver `troubleshooting.md`).                                                                                                                                                                                                                                                                                                                              |
| Auditoría              | Cada mutación registra un evento `crm.<entidad>.<acción>` en el outbox (`AUDIT`), que se envía a admin-bff si `AUDIT_ADAPTER=http`.                                                                                                                                                                                                                                                                                                                                                     |
| Trazabilidad           | `X-Request-Id` propagado. Todas las respuestas llevan `X-Service-Version`.                                                                                                                                                                                                                                                                                                                                                                                                              |
| Paginación             | Cursor opaco en base64url (`cursor`, `nextCursor`). `limit` 1–100 (por defecto 25). `sort` = `campo` o `-campo` con lista blanca por recurso; un campo no permitido es **400**.                                                                                                                                                                                                                                                                                                         |

> Ejemplos con valores ficticios. `<SID>`, `<CSRF>` son placeholders. UUID de ejemplo: `0195...`.

```bash
export CRM=http://localhost:3003/api/crm/v1
export SID='<SID>'
export CSRF='<CSRF>'
export H_CSRF="X-CSRF-Token: $CSRF"
export H_COOKIE="Cookie: knx_sid=$SID; knx_csrf=$CSRF"   # __Host-knx_csrf con COOKIE_SECURE=true
export H_ORIGIN="Origin: http://localhost:5173"          # APP_BASE_URL: las escrituras con sesión mandan Origin
```

## Índice

**Actividades**: [1](#1-get-apicrmv1activities) GET `/activities` · [2](#2-get-apicrmv1activitiesid) GET `/activities/:id` · [3](#3-post-apicrmv1activities) POST `/activities` · [4](#4-patch-apicrmv1activitiesid) PATCH `/activities/:id` · [5](#5-delete-apicrmv1activitiesid) DELETE `/activities/:id` · [6](#6-get-apicrmv1companiesidtimeline) GET `/companies/:id/timeline` · [7](#7-get-apicrmv1contactsidtimeline) GET `/contacts/:id/timeline`

**Empresas**: [8](#8-get-apicrmv1companies) GET `/companies` · [9](#9-get-apicrmv1companiesid) GET `/companies/:id` · [10](#10-post-apicrmv1companies) POST `/companies` · [11](#11-patch-apicrmv1companiesid) PATCH `/companies/:id` · [12](#12-delete-apicrmv1companiesid) DELETE `/companies/:id`

**Contactos**: [13](#13-get-apicrmv1contacts) GET `/contacts` · [14](#14-get-apicrmv1contactsexport) GET `/contacts/export` · [15](#15-post-apicrmv1contactsimport) POST `/contacts/import` · [16](#16-get-apicrmv1contactsid) GET `/contacts/:id` · [17](#17-post-apicrmv1contacts) POST `/contacts` · [18](#18-patch-apicrmv1contactsid) PATCH `/contacts/:id` · [19](#19-delete-apicrmv1contactsid) DELETE `/contacts/:id`

**Dashboard**: [20](#20-get-apicrmv1dashboard) GET `/dashboard`

**Deals**: [21](#21-get-apicrmv1deals) GET `/deals` · [22](#22-get-apicrmv1dealsboard) GET `/deals/board` · [23](#23-get-apicrmv1dealsid) GET `/deals/:id` · [24](#24-post-apicrmv1deals) POST `/deals` · [25](#25-patch-apicrmv1dealsid) PATCH `/deals/:id` · [26](#26-patch-apicrmv1dealsidstage) PATCH `/deals/:id/stage` · [27](#27-delete-apicrmv1dealsid) DELETE `/deals/:id`

**Health**: [28](#28-get-apicrmv1health) GET `/health` · [29](#29-get-apicrmv1healthready) GET `/health/ready`

**Pipelines**: [30](#30-get-apicrmv1pipelines) GET `/pipelines` · [31](#31-get-apicrmv1pipelinesid) GET `/pipelines/:id` · [32](#32-post-apicrmv1pipelines) POST `/pipelines` · [33](#33-patch-apicrmv1pipelinesid) PATCH `/pipelines/:id` · [34](#34-delete-apicrmv1pipelinesid) DELETE `/pipelines/:id` · [35](#35-post-apicrmv1pipelinesidstages) POST `/pipelines/:id/stages` · [36](#36-put-apicrmv1pipelinesidstagesorder) PUT `/pipelines/:id/stages/order` · [37](#37-patch-apicrmv1pipelinesidstagesstageid) PATCH `/pipelines/:id/stages/:stageId` · [38](#38-delete-apicrmv1pipelinesidstagesstageid) DELETE `/pipelines/:id/stages/:stageId`

**Etiquetas**: [39](#39-get-apicrmv1tags) GET `/tags` · [40](#40-post-apicrmv1tags) POST `/tags` · [41](#41-delete-apicrmv1tagsid) DELETE `/tags/:id`

---

## Actividades

Tipos: `CALL`, `MEETING`, `TASK`, `NOTE`. Las actividades `system: true` son automáticas (p. ej. al mover un deal de etapa). Una actividad pertenece a como máximo una empresa, un contacto o un deal (los ids se envían opcionales).

### 1. GET /api/crm/v1/activities

- **Permiso:** `crm:activities.read`.
- **Query:**

| Query                              | Tipo                | Validación                                        |
| ---------------------------------- | ------------------- | ------------------------------------------------- |
| `cursor`, `limit`, `sort`, `q`     | comunes             | `limit` 1–100 (25). `q` ≤ 100.                    |
| `type`                             | enum                | `CALL`, `MEETING`, `TASK`, `NOTE`.                |
| `ownerId`                          | string              | ≤ 128.                                            |
| `companyId`, `contactId`, `dealId` | UUID                | —                                                 |
| `completed`                        | `true` \| `false`   | —                                                 |
| `overdue`                          | `true` \| `false`   | Vencidas: `dueAt` < ahora y sin completar.        |
| `dueFrom`, `dueTo`                 | ISO 8601 con offset | Rango de vencimiento.                             |
| `system`                           | `true` \| `false`   | Incluir actividades automáticas (por defecto sí). |

- **Respuesta:** `200 { items, nextCursor }`.

```bash
curl -s "$CRM/activities?overdue=true&type=TASK&limit=10" -H "$H_COOKIE"
```

```json
{
  "items": [
    {
      "id": "0195c100-0000-7000-8000-000000000001",
      "type": "TASK",
      "subject": "Llamar a Ana",
      "notes": null,
      "dueAt": "2026-12-10T15:00:00.000Z",
      "completedAt": null,
      "system": false,
      "companyId": null,
      "contactId": "0195c200-0000-7000-8000-000000000002",
      "dealId": null,
      "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
      "version": 1
    }
  ],
  "nextCursor": null
}
```

### 2. GET /api/crm/v1/activities/:id

- **Permiso:** `crm:activities.read`. **Respuesta:** `200` actividad. **404** `Actividad no encontrada`. **400** UUID inválido.

```bash
curl -s "$CRM/activities/0195c100-0000-7000-8000-000000000001" -H "$H_COOKIE"
```

```json
{
  "id": "0195c100-0000-7000-8000-000000000001",
  "type": "TASK",
  "subject": "Llamar a Ana",
  "notes": null,
  "dueAt": "2026-12-10T15:00:00.000Z",
  "completedAt": null,
  "system": false,
  "companyId": null,
  "contactId": "0195c200-0000-7000-8000-000000000002",
  "dealId": null,
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 1
}
```

### 3. POST /api/crm/v1/activities

- **Permiso:** `crm:activities.write`. **CSRF:** sí.
- **Body** (`.strict()`: campos desconocidos → 400):

| Campo                              | Tipo                        | Req. | Validación                                   |
| ---------------------------------- | --------------------------- | ---- | -------------------------------------------- |
| `type`                             | enum                        | sí   | `CALL`, `MEETING`, `TASK`, `NOTE`.           |
| `subject`                          | string                      | sí   | 1–200, se recorta.                           |
| `notes`                            | string \| null              | no   | ≤ 4000. Vacío = `null`.                      |
| `dueAt`                            | ISO 8601 con offset \| null | no   | Fecha de vencimiento.                        |
| `companyId`, `contactId`, `dealId` | UUID \| null                | no   | Referencias existentes (422 si no existen).  |
| `ownerId`                          | string                      | no   | ≤ 128. Por defecto, el usuario de la sesión. |

- **Respuesta:** `201` actividad. **400** validación. **422** referencia inexistente.

```bash
curl -s -X POST "$CRM/activities" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" -H 'Content-Type: application/json' \
  -d '{"type":"CALL","subject":"Llamar a Ana","dueAt":"2026-12-15T15:00:00-03:00","contactId":"0195c200-0000-7000-8000-000000000002"}'
```

```json
{
  "id": "0195c100-0000-7000-8000-000000000003",
  "type": "CALL",
  "subject": "Llamar a Ana",
  "notes": null,
  "dueAt": "2026-12-15T18:00:00.000Z",
  "completedAt": null,
  "system": false,
  "companyId": null,
  "contactId": "0195c200-0000-7000-8000-000000000002",
  "dealId": null,
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 1
}
```

### 4. PATCH /api/crm/v1/activities/:id

- **Permiso:** `crm:activities.write`. **CSRF:** sí. **Versión:** `If-Match` o `version` (**428** si falta, **409** si cambió).
- **Body** (parcial, `.strict()`): los campos de `POST` (todos opcionales) más `completed` (boolean: marca o desmarca `completedAt`) y `version`.
- **Respuesta:** `200` actividad actualizada.

```bash
curl -s -X PATCH "$CRM/activities/0195c100-0000-7000-8000-000000000001" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" \
  -H 'If-Match: "1"' -H 'Content-Type: application/json' -d '{"completed":true}'
```

```json
{
  "id": "0195c100-0000-7000-8000-000000000001",
  "type": "TASK",
  "subject": "Llamar a Ana",
  "notes": null,
  "dueAt": "2026-12-10T15:00:00.000Z",
  "completedAt": "2026-12-12T16:00:00.000Z",
  "system": false,
  "companyId": null,
  "contactId": "0195c200-0000-7000-8000-000000000002",
  "dealId": null,
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 2
}
```

### 5. DELETE /api/crm/v1/activities/:id

- **Permiso:** `crm:activities.write`. **CSRF:** sí. **If-Match:** obligatorio (428 si falta, 409 si no coincide).
- **Respuesta:** `204`. **404** `... no encontrado`.

```bash
curl -i -X DELETE "$CRM/activities/0195c100-0000-7000-8000-000000000003" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN"
```

```http
HTTP/1.1 204 No Content
```

### 6. GET /api/crm/v1/companies/:id/timeline

- **Permiso:** `crm:companies.read`.
- **Query:** `cursor` (≤ 600), `limit` (1–100, 25).
- **Respuesta:** `200 { items, nextCursor }` con las actividades de la empresa, incluidas las de sus deals.

```bash
curl -s "$CRM/companies/0195c300-0000-7000-8000-000000000003/timeline?limit=5" -H "$H_COOKIE"
```

```json
{
  "items": [
    {
      "id": "0195c100-0000-7000-8000-000000000004",
      "type": "NOTE",
      "subject": "Stage movido a Propuesta",
      "system": true,
      "dealId": "0195c400-0000-7000-8000-000000000004",
      "companyId": "0195c300-0000-7000-8000-000000000003",
      "createdAt": "2026-12-11T10:00:00.000Z"
    }
  ],
  "nextCursor": null
}
```

### 7. GET /api/crm/v1/contacts/:id/timeline

- **Permiso:** `crm:contacts.read`. Misma forma que el anterior. Incluye las actividades de los deals del contacto.

```bash
curl -s "$CRM/contacts/0195c200-0000-7000-8000-000000000002/timeline?limit=5" -H "$H_COOKIE"
```

```json
{
  "items": [
    {
      "id": "0195c100-0000-7000-8000-000000000005",
      "type": "CALL",
      "subject": "Llamar a Ana",
      "system": false,
      "contactId": "0195c200-0000-7000-8000-000000000002",
      "createdAt": "2026-12-09T12:00:00.000Z"
    }
  ],
  "nextCursor": null
}
```

---

## Empresas

Tamaños: `MICRO`, `SMALL`, `MEDIUM`, `LARGE`, `ENTERPRISE`. `country` es ISO 3166 de 2 letras (se normaliza a mayúsculas).

### 8. GET /api/crm/v1/companies

- **Permiso:** `crm:companies.read`.
- **Query:** comunes (`sort` permitido: `name`, `createdAt`, `updatedAt`) + `ownerId` (≤ 128), `industry` (≤ 100), `size` (enum), `tagId` (UUID).
- **Respuesta:** `200 { items, nextCursor }`.

```bash
curl -s "$CRM/companies?size=ENTERPRISE&sort=-createdAt&limit=10" -H "$H_COOKIE"
```

```json
{
  "items": [
    {
      "id": "0195c300-0000-7000-8000-000000000001",
      "name": "Acme Corporation",
      "taxId": null,
      "industry": "Manufactura",
      "size": "ENTERPRISE",
      "website": "https://acme.example.test",
      "address": null,
      "city": "Springfield",
      "country": "US",
      "ownerId": "seed-owner",
      "version": 1,
      "tags": [],
      "createdAt": "2026-10-01T10:00:00.000Z"
    }
  ],
  "nextCursor": null
}
```

### 9. GET /api/crm/v1/companies/:id

- **Permiso:** `crm:companies.read`. **404** `Empresa no encontrada`.

```bash
curl -s "$CRM/companies/0195c300-0000-7000-8000-000000000001" -H "$H_COOKIE"
```

```json
{
  "id": "0195c300-0000-7000-8000-000000000001",
  "name": "Acme Corporation",
  "taxId": null,
  "industry": "Manufactura",
  "size": "ENTERPRISE",
  "website": "https://acme.example.test",
  "address": null,
  "city": "Springfield",
  "country": "US",
  "ownerId": "seed-owner",
  "version": 1,
  "tags": []
}
```

### 10. POST /api/crm/v1/companies

- **Permiso:** `crm:companies.write`. **CSRF:** sí. **Body** (`.strict()`):

| Campo      | Tipo                | Req. | Validación                                   |
| ---------- | ------------------- | ---- | -------------------------------------------- |
| `name`     | string              | sí   | 1–200.                                       |
| `taxId`    | string \| null      | no   | ≤ 50.                                        |
| `industry` | string \| null      | no   | ≤ 100.                                       |
| `size`     | enum \| null        | no   | `MICRO` … `ENTERPRISE`.                      |
| `website`  | URL http(s) \| null | no   | ≤ 300.                                       |
| `address`  | string \| null      | no   | ≤ 300.                                       |
| `city`     | string \| null      | no   | ≤ 100.                                       |
| `country`  | string \| null      | no   | 2 letras.                                    |
| `ownerId`  | string              | no   | ≤ 128. Por defecto, el usuario de la sesión. |
| `tagIds`   | UUID[]              | no   | ≤ 30. Deben existir (422).                   |

- **Respuesta:** `201` empresa. **400** validación.

```bash
curl -s -X POST "$CRM/companies" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" -H 'Content-Type: application/json' \
  -d '{"name":"Globex Industries","size":"LARGE","country":"us","website":"https://globex.example.test"}'
```

```json
{
  "id": "0195c300-0000-7000-8000-000000000009",
  "name": "Globex Industries",
  "taxId": null,
  "industry": null,
  "size": "LARGE",
  "website": "https://globex.example.test",
  "address": null,
  "city": null,
  "country": "US",
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 1,
  "tags": []
}
```

### 11. PATCH /api/crm/v1/companies/:id

- **Permiso:** `crm:companies.write`. **CSRF:** sí. **Versión:** `If-Match` o `version` (428/409).
- **Body:** parcial de `POST` (`name` opcional) + `version`.

```bash
curl -s -X PATCH "$CRM/companies/0195c300-0000-7000-8000-000000000009" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" \
  -H 'If-Match: "1"' -H 'Content-Type: application/json' -d '{"industry":"Logística"}'
```

```json
{
  "id": "0195c300-0000-7000-8000-000000000009",
  "name": "Globex Industries",
  "taxId": null,
  "industry": "Logística",
  "size": "LARGE",
  "website": "https://globex.example.test",
  "address": null,
  "city": null,
  "country": "US",
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 2,
  "tags": []
}
```

### 12. DELETE /api/crm/v1/companies/:id

- **Permiso:** `crm:companies.write`. **CSRF:** sí. **If-Match:** obligatorio (428 si falta, 409 si no coincide).
- **Efecto:** borrado lógico. Los contactos y deals que la referenciaban quedan **sin empresa** (no apuntan a un registro borrado).
- **Respuesta:** `204`.

```bash
curl -i -X DELETE "$CRM/companies/0195c300-0000-7000-8000-000000000009" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN"
```

```http
HTTP/1.1 204 No Content
```

---

## Contactos

### 13. GET /api/crm/v1/contacts

- **Permiso:** `crm:contacts.read`.
- **Query:** comunes (`sort`: `name`, `createdAt`, `updatedAt`) + `ownerId`, `companyId` (UUID), `tagId` (UUID). `q` busca por nombre y email.
- **Respuesta:** `200 { items, nextCursor }`. Cada item incluye `tags` (`id`, `name`, `color`) y `company` (`id`, `name`).

```bash
curl -s "$CRM/contacts?q=ana&limit=5" -H "$H_COOKIE"
```

```json
{
  "items": [
    {
      "id": "0195c200-0000-7000-8000-000000000002",
      "name": "Ana Pérez",
      "email": "ana.perez@example.test",
      "phone": "+595 981 000000",
      "jobTitle": "Gerente de compras",
      "companyId": "0195c300-0000-7000-8000-000000000001",
      "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
      "version": 1,
      "tags": [{ "id": "0195c500-0000-7000-8000-000000000001", "name": "VIP", "color": "#f59e0b" }],
      "company": { "id": "0195c300-0000-7000-8000-000000000001", "name": "Acme Corporation" }
    }
  ],
  "nextCursor": null
}
```

### 14. GET /api/crm/v1/contacts/export

- **Permiso:** `crm:contacts.read`.
- **Query:** los mismos filtros que el listado (sin paginar).
- **Respuesta:** `200` `text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="contacts.csv"`. Streaming. Las celdas con `= + - @` se neutralizan contra inyección de fórmulas.
- **Encabezados:** `name,email,phone,jobTitle,company,tags,owner,createdAt` (las etiquetas se separan con `;`).

```bash
curl -s -OJ "$CRM/contacts/export?companyId=0195c300-0000-7000-8000-000000000001" -H "$H_COOKIE"
```

```csv
name,email,phone,jobTitle,company,tags,owner,createdAt
Ana Pérez,ana.perez@example.test,+595 981 000000,Gerente de compras,Acme Corporation,VIP,0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d,2026-11-02T13:10:44.120Z
```

### 15. POST /api/crm/v1/contacts/import

- **Permiso:** `crm:import.write`. **CSRF:** sí.
- **Body:** **`text/csv`** en streaming (no JSON). Otro `Content-Type` → **415** `Content-Type debe ser text/csv`.
- **Encabezados:** `name,email,phone,jobTitle,company,tags`. Aliases en español: `nombre`, `correo`, `telefono`, `cargo`, `empresa`, `etiquetas`.
- **Reglas:**
  - Idempotente por `email` (normalizado a minúsculas): una fila con email existente **actualiza** el contacto.
  - Crea empresas y etiquetas que no existan. Las etiquetas vacías no cambian nada; si vienen, deben coincidir como conjunto.
  - Límites: `IMPORT_MAX_BYTES` (5 MiB por defecto) → **413** `El archivo supera N bytes`; `IMPORT_MAX_ROWS` (20000) → **413** `Máximo N filas por importación`.
  - Filas inválidas no detienen el resto: se reportan en `errors` (truncado a `IMPORT_MAX_REPORTED_ERRORS`, 200).
- **Respuesta:** `200 ImportReport` = `{ total, created, updated, unchanged, failed, errors: [{ row, field?, message }], errorsTruncated }`. `row` es el número de fila del archivo (la 1 es el encabezado). `failed` es el conteo real aunque `errors` esté truncado.

```bash
curl -s -X POST "$CRM/contacts/import" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" -H 'Content-Type: text/csv' \
  --data-binary $'nombre,correo,empresa,etiquetas\nLuis Gómez,luis.gomez@example.test,Globex Industries,VIP\nSin Email,no-es-email,,\n'
```

```json
{
  "total": 2,
  "created": 1,
  "updated": 0,
  "unchanged": 0,
  "failed": 1,
  "errors": [{ "row": 3, "field": "email", "message": "<mensaje de validación de la fila>" }],
  "errorsTruncated": false
}
```

### 16. GET /api/crm/v1/contacts/:id

- **Permiso:** `crm:contacts.read`. **404** `Contacto no encontrado`.

```bash
curl -s "$CRM/contacts/0195c200-0000-7000-8000-000000000002" -H "$H_COOKIE"
```

```json
{
  "id": "0195c200-0000-7000-8000-000000000002",
  "name": "Ana Pérez",
  "email": "ana.perez@example.test",
  "phone": "+595 981 000000",
  "jobTitle": "Gerente de compras",
  "companyId": "0195c300-0000-7000-8000-000000000001",
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 1,
  "tags": [],
  "company": { "id": "0195c300-0000-7000-8000-000000000001", "name": "Acme Corporation" }
}
```

### 17. POST /api/crm/v1/contacts

- **Permiso:** `crm:contacts.write`. **CSRF:** sí. **Body** (`.strict()`):

| Campo       | Tipo           | Req. | Validación                                                |
| ----------- | -------------- | ---- | --------------------------------------------------------- |
| `name`      | string         | sí   | 1–200.                                                    |
| `email`     | email \| null  | no   | Se normaliza a minúsculas; ≤ 320. Único en toda la tabla. |
| `phone`     | string \| null | no   | ≤ 40.                                                     |
| `jobTitle`  | string \| null | no   | ≤ 120.                                                    |
| `companyId` | UUID \| null   | no   | Debe existir (422).                                       |
| `ownerId`   | string         | no   | ≤ 128. Por defecto, el usuario de la sesión.              |
| `tagIds`    | UUID[]         | no   | ≤ 30.                                                     |

- **Respuesta:** `201` contacto. **409** `Ya existe un contacto con ese email`. **422** empresa o etiqueta inexistente.

```bash
curl -s -X POST "$CRM/contacts" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" -H 'Content-Type: application/json' \
  -d '{"name":"Luis Gómez","email":"Luis.Gomez@Example.test","companyId":"0195c300-0000-7000-8000-000000000009"}'
```

```json
{
  "id": "0195c200-0000-7000-8000-000000000010",
  "name": "Luis Gómez",
  "email": "luis.gomez@example.test",
  "phone": null,
  "jobTitle": null,
  "companyId": "0195c300-0000-7000-8000-000000000009",
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 1,
  "tags": [],
  "company": { "id": "0195c300-0000-7000-8000-000000000009", "name": "Globex Industries" }
}
```

### 18. PATCH /api/crm/v1/contacts/:id

- **Permiso:** `crm:contacts.write`. **CSRF:** sí. **Versión:** `If-Match` o `version`.
- **Body:** parcial de `POST` + `version`. **409** por email duplicado o versión.

```bash
curl -s -X PATCH "$CRM/contacts/0195c200-0000-7000-8000-000000000010" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" \
  -H 'If-Match: "1"' -H 'Content-Type: application/json' -d '{"jobTitle":"Director comercial"}'
```

```json
{
  "id": "0195c200-0000-7000-8000-000000000010",
  "name": "Luis Gómez",
  "email": "luis.gomez@example.test",
  "phone": null,
  "jobTitle": "Director comercial",
  "companyId": "0195c300-0000-7000-8000-000000000009",
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 2,
  "tags": [],
  "company": { "id": "0195c300-0000-7000-8000-000000000009", "name": "Globex Industries" }
}
```

### 19. DELETE /api/crm/v1/contacts/:id

- **Permiso:** `crm:contacts.write`. **CSRF:** sí. **If-Match:** obligatorio (428/409). **Respuesta:** `204`.

```bash
curl -i -X DELETE "$CRM/contacts/0195c200-0000-7000-8000-000000000010" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN"
```

```http
HTTP/1.1 204 No Content
```

---

## Dashboard

### 20. GET /api/crm/v1/dashboard

- **Permiso:** `crm:deals.read`.
- **Query:** `pipelineId` (UUID, opcional). Sin él, usa el pipeline por defecto (o el más antiguo).
- **Respuesta:** `200` con `pipeline` (`{id, name}` o `null`), `stages` (por etapa: `count` y montos por moneda), `openDeals`, `weighted` (monto ponderado por moneda), `wonThisMonth` (`{count, amounts}`) y `overdueActivities` (actividades vencidas no automáticas). Sin pipelines devuelve el esqueleto vacío.

```bash
curl -s "$CRM/dashboard" -H "$H_COOKIE"
```

```json
{
  "pipeline": { "id": "0195c600-0000-7000-8000-000000000001", "name": "Ventas" },
  "stages": [
    {
      "id": "0195c610-0000-7000-8000-000000000001",
      "name": "Prospecto",
      "position": 1,
      "kind": "OPEN",
      "count": 3,
      "amounts": [{ "currency": "USD", "amount": "12000.00" }]
    }
  ],
  "openDeals": 3,
  "weighted": [{ "currency": "USD", "amount": "4200.00" }],
  "wonThisMonth": { "count": 1, "amounts": [{ "currency": "USD", "amount": "5000.00" }] },
  "overdueActivities": 2
}
```

---

## Deals

Un deal pertenece a un pipeline y a una etapa. `amount` es decimal en string (hasta 16 enteros y 2 decimales; acepta número). `currency` es ISO 4217. `probability` 0–100.

### 21. GET /api/crm/v1/deals

- **Permiso:** `crm:deals.read`.
- **Query:** comunes (`sort`: `createdAt`, `updatedAt`, `title`, `amount` — `amount` ordena como decimal) + `pipelineId`, `stageId`, `companyId`, `contactId` (UUID), `ownerId`, `currency` (ISO 4217), `status` (`open` \| `won` \| `lost`, según el tipo de etapa), `tagId`.
- **Respuesta:** `200 { items, nextCursor }`.

```bash
curl -s "$CRM/deals?status=open&sort=-amount&currency=USD" -H "$H_COOKIE"
```

```json
{
  "items": [
    {
      "id": "0195c400-0000-7000-8000-000000000004",
      "title": "Renovación Acme",
      "amount": "5000.00",
      "currency": "USD",
      "pipelineId": "0195c600-0000-7000-8000-000000000001",
      "stageId": "0195c610-0000-7000-8000-000000000003",
      "probability": 60,
      "expectedCloseDate": "2026-12-31",
      "closedAt": null,
      "companyId": "0195c300-0000-7000-8000-000000000001",
      "contactId": "0195c200-0000-7000-8000-000000000002",
      "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
      "version": 3
    }
  ],
  "nextCursor": null
}
```

### 22. GET /api/crm/v1/deals/board

- **Permiso:** `crm:deals.read`.
- **Query:** `pipelineId` (UUID), `q` (≤ 100), `ownerId` (≤ 128).
- **Respuesta:** `200 { pipeline: {id, name}, columns: [{ stage, count, deals }] }`. **404** `No hay pipelines configurados` si no hay ninguno.

```bash
curl -s "$CRM/deals/board?pipelineId=0195c600-0000-7000-8000-000000000001" -H "$H_COOKIE"
```

```json
{
  "pipeline": { "id": "0195c600-0000-7000-8000-000000000001", "name": "Ventas" },
  "columns": [
    {
      "stage": {
        "id": "0195c610-0000-7000-8000-000000000003",
        "name": "Propuesta",
        "position": 3,
        "kind": "OPEN",
        "defaultProbability": 60
      },
      "count": 1,
      "deals": [
        {
          "id": "0195c400-0000-7000-8000-000000000004",
          "title": "Renovación Acme",
          "amount": "5000.00",
          "currency": "USD",
          "version": 3
        }
      ]
    }
  ]
}
```

### 23. GET /api/crm/v1/deals/:id

- **Permiso:** `crm:deals.read`. **404** `Deal no encontrado`.

```bash
curl -s "$CRM/deals/0195c400-0000-7000-8000-000000000004" -H "$H_COOKIE"
```

```json
{
  "id": "0195c400-0000-7000-8000-000000000004",
  "title": "Renovación Acme",
  "amount": "5000.00",
  "currency": "USD",
  "pipelineId": "0195c600-0000-7000-8000-000000000001",
  "stageId": "0195c610-0000-7000-8000-000000000003",
  "probability": 60,
  "expectedCloseDate": "2026-12-31",
  "closedAt": null,
  "companyId": "0195c300-0000-7000-8000-000000000001",
  "contactId": "0195c200-0000-7000-8000-000000000002",
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 3,
  "tags": []
}
```

### 24. POST /api/crm/v1/deals

- **Permiso:** `crm:deals.write`. **CSRF:** sí. **Body** (`.strict()`):

| Campo                    | Tipo                       | Req.       | Validación                                                                         |
| ------------------------ | -------------------------- | ---------- | ---------------------------------------------------------------------------------- |
| `title`                  | string                     | sí         | 1–200.                                                                             |
| `amount`                 | number \| string           | no (`"0"`) | Decimal ≤ 16 enteros y 2 decimales.                                                |
| `currency`               | string                     | sí         | ISO 4217 (`USD`, `PYG`, …).                                                        |
| `pipelineId`             | UUID                       | no         | Por defecto, el pipeline por defecto.                                              |
| `stageId`                | UUID                       | no         | Por defecto, la **primera** etapa del pipeline. Debe pertenecer al pipeline (422). |
| `probability`            | int 0–100                  | no         | Por defecto, la probabilidad de la etapa.                                          |
| `expectedCloseDate`      | fecha `YYYY-MM-DD` \| null | no         | —                                                                                  |
| `companyId`, `contactId` | UUID \| null               | no         | Deben existir (422).                                                               |
| `ownerId`                | string                     | no         | Por defecto, el usuario de la sesión.                                              |
| `tagIds`                 | UUID[]                     | no         | ≤ 30.                                                                              |

- **Respuesta:** `201` deal. **422** `No hay un pipeline configurado` / `El pipeline no tiene etapas` / `La etapa indicada no existe en el pipeline`.
- **Efecto:** si el owner no es el usuario de la sesión, se notifica al owner (`Se te asignó un deal`).

```bash
curl -s -X POST "$CRM/deals" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" -H 'Content-Type: application/json' \
  -d '{"title":"Piloto Globex","amount":"1500.5","currency":"usd","companyId":"0195c300-0000-7000-8000-000000000009"}'
```

```json
{
  "id": "0195c400-0000-7000-8000-000000000010",
  "title": "Piloto Globex",
  "amount": "1500.50",
  "currency": "USD",
  "pipelineId": "0195c600-0000-7000-8000-000000000001",
  "stageId": "0195c610-0000-7000-8000-000000000001",
  "probability": 10,
  "expectedCloseDate": null,
  "closedAt": null,
  "companyId": "0195c300-0000-7000-8000-000000000009",
  "contactId": null,
  "ownerId": "0195f3c2-8a1e-7d4b-9c2a-5e6f7a8b9c0d",
  "version": 1
}
```

### 25. PATCH /api/crm/v1/deals/:id

- **Permiso:** `crm:deals.write`. **CSRF:** sí. **Versión:** `If-Match` o `version`.
- **Body** (parcial, `.strict()`): `title`, `amount`, `currency`, `probability`, `expectedCloseDate`, `companyId`, `contactId`, `ownerId`, `tagIds`, `version`. **No** cambia la etapa: usar `PATCH /deals/:id/stage`.

```bash
curl -s -X PATCH "$CRM/deals/0195c400-0000-7000-8000-000000000010" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" \
  -H 'If-Match: "1"' -H 'Content-Type: application/json' -d '{"amount":"2000"}'
```

```json
{
  "id": "0195c400-0000-7000-8000-000000000010",
  "title": "Piloto Globex",
  "amount": "2000.00",
  "currency": "USD",
  "pipelineId": "0195c600-0000-7000-8000-000000000001",
  "stageId": "0195c610-0000-7000-8000-000000000001",
  "probability": 10,
  "closedAt": null,
  "version": 2
}
```

### 26. PATCH /api/crm/v1/deals/:id/stage

- **Permiso:** `crm:deals.write`. **CSRF:** sí. **Versión:** `If-Match` o `version`.
- **Body** (`.strict()`): `stageId` (UUID, **req.**), `probability` (int 0–100, opcional; si no viene, la de la etapa), `version` (opcional).
- **Efectos:**
  - Cambia la etapa. `closedAt` se pone al pasar a etapa `WON` o `LOST`, y se limpia al volver a `OPEN`.
  - Crea una **actividad automática** (`system: true`) que registra el movimiento.
- **Respuesta:** `200` deal actualizado. **422** `La etapa indicada no existe en el pipeline`. **409** versión.

```bash
curl -s -X PATCH "$CRM/deals/0195c400-0000-7000-8000-000000000010/stage" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" \
  -H 'If-Match: "2"' -H 'Content-Type: application/json' -d '{"stageId":"0195c610-0000-7000-8000-000000000003"}'
```

```json
{
  "id": "0195c400-0000-7000-8000-000000000010",
  "title": "Piloto Globex",
  "amount": "2000.00",
  "currency": "USD",
  "pipelineId": "0195c600-0000-7000-8000-000000000001",
  "stageId": "0195c610-0000-7000-8000-000000000003",
  "probability": 60,
  "closedAt": null,
  "version": 3
}
```

### 27. DELETE /api/crm/v1/deals/:id

- **Permiso:** `crm:deals.write`. **CSRF:** sí. **If-Match:** obligatorio (428/409). **Respuesta:** `204`.

```bash
curl -i -X DELETE "$CRM/deals/0195c400-0000-7000-8000-000000000010" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN"
```

```http
HTTP/1.1 204 No Content
```

---

## Health

### 28. GET /api/crm/v1/health

- **Auth:** pública. Sin rate limit. Liveness.

```bash
curl -s "$CRM/health"
```

```json
{ "status": "ok", "info": {}, "error": {}, "details": {} }
```

### 29. GET /api/crm/v1/health/ready

- **Auth:** pública. Readiness: Postgres (`prisma.ping`) y Redis si hay cliente.

```bash
curl -s "$CRM/health/ready"
```

```json
{
  "status": "ok",
  "info": { "postgres": { "status": "up" }, "redis": { "status": "up" } },
  "error": {},
  "details": { "postgres": { "status": "up" }, "redis": { "status": "up" } }
}
```

---

## Pipelines

Un pipeline tiene etapas ordenadas (`position`). Cada etapa tiene `kind` (`OPEN`, `WON`, `LOST`) y `defaultProbability`. Si no se indican etapas al crear, nacen seis por defecto: Prospecto (10 %), Calificado (30 %), Propuesta (60 %), Negociación (80 %), Ganado (100 %, WON) y Perdido (0 %, LOST).

### 30. GET /api/crm/v1/pipelines

- **Permiso:** `crm:deals.read` **o** `crm:pipelines.write`.
- **Query:** ninguna. **No está paginado por diseño**: un tenant tiene unos pocos pipelines (cada uno trae sus etapas y la UI los edita todos juntos). Devuelve todos los pipelines no borrados, primero el de por defecto y luego por antigüedad.
- **Respuesta:** `200 PipelineView[]` (arreglo directo) con sus etapas ordenadas por `position`.

```bash
curl -s "$CRM/pipelines" -H "$H_COOKIE"
```

```json
[
  {
    "id": "0195c600-0000-7000-8000-000000000001",
    "name": "Ventas",
    "isDefault": true,
    "version": 1,
    "stages": [
      {
        "id": "0195c610-0000-7000-8000-000000000001",
        "name": "Prospecto",
        "position": 1,
        "defaultProbability": 10,
        "kind": "OPEN",
        "version": 1
      }
    ]
  }
]
```

### 31. GET /api/crm/v1/pipelines/:id

- **Permiso:** `crm:deals.read` **o** `crm:pipelines.write`. **404** `Pipeline no encontrado`.

```bash
curl -s "$CRM/pipelines/0195c600-0000-7000-8000-000000000001" -H "$H_COOKIE"
```

```json
{
  "id": "0195c600-0000-7000-8000-000000000001",
  "name": "Ventas",
  "isDefault": true,
  "version": 1,
  "stages": [
    {
      "id": "0195c610-0000-7000-8000-000000000001",
      "name": "Prospecto",
      "position": 1,
      "defaultProbability": 10,
      "kind": "OPEN",
      "version": 1
    }
  ]
}
```

### 32. POST /api/crm/v1/pipelines

- **Permiso:** `crm:pipelines.write`. **CSRF:** sí. **Body** (`.strict()`): `name` (1–120, req.), `isDefault` (boolean, opcional), `stages` (array 1–30 de `{name (1–80), defaultProbability (0–100), kind}`, opcional; si no viene, las seis por defecto).
- **Respuesta:** `201` pipeline con etapas.

```bash
curl -s -X POST "$CRM/pipelines" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" -H 'Content-Type: application/json' \
  -d '{"name":"Partners","stages":[{"name":"Contacto","defaultProbability":20,"kind":"OPEN"},{"name":"Firmado","defaultProbability":100,"kind":"WON"}]}'
```

```json
{
  "id": "0195c600-0000-7000-8000-000000000002",
  "name": "Partners",
  "isDefault": false,
  "version": 1,
  "stages": [
    {
      "id": "0195c610-0000-7000-8000-000000000010",
      "name": "Contacto",
      "position": 1,
      "defaultProbability": 20,
      "kind": "OPEN",
      "version": 1
    },
    {
      "id": "0195c610-0000-7000-8000-000000000011",
      "name": "Firmado",
      "position": 2,
      "defaultProbability": 100,
      "kind": "WON",
      "version": 1
    }
  ]
}
```

### 33. PATCH /api/crm/v1/pipelines/:id

- **Permiso:** `crm:pipelines.write`. **CSRF:** sí. **Versión:** `If-Match` o `version`.
- **Body:** `name` (opcional), `isDefault` (opcional), `version`.

```bash
curl -s -X PATCH "$CRM/pipelines/0195c600-0000-7000-8000-000000000002" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" \
  -H 'If-Match: "1"' -H 'Content-Type: application/json' -d '{"name":"Partners LATAM"}'
```

```json
{
  "id": "0195c600-0000-7000-8000-000000000002",
  "name": "Partners LATAM",
  "isDefault": false,
  "version": 2,
  "stages": []
}
```

### 34. DELETE /api/crm/v1/pipelines/:id

- **Permiso:** `crm:pipelines.write`. **CSRF:** sí. **If-Match:** obligatorio (428 si falta, 409 si no coincide).
- **Respuesta:** `204`. **409** `El pipeline tiene deals; muévalos antes de eliminarlo`.

```bash
curl -i -X DELETE "$CRM/pipelines/0195c600-0000-7000-8000-000000000002" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN"
```

```http
HTTP/1.1 409 Conflict
Content-Type: application/problem+json

{"type":"about:blank","title":"Conflict","status":409,"detail":"El pipeline tiene deals; muévalos antes de eliminarlo","instance":"/api/crm/v1/pipelines/0195c600-0000-7000-8000-000000000002"}
```

### 35. POST /api/crm/v1/pipelines/:id/stages

- **Permiso:** `crm:pipelines.write`. **CSRF:** sí.
- **Body** (`.strict()`): `name` (1–80, req.), `defaultProbability` (0–100, por defecto 0), `kind` (`OPEN` por defecto).
- **Efecto:** agrega la etapa al final del pipeline.
- **Respuesta:** `201` pipeline actualizado.

```bash
curl -s -X POST "$CRM/pipelines/0195c600-0000-7000-8000-000000000002/stages" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" \
  -H 'Content-Type: application/json' -d '{"name":"Negociación","defaultProbability":70,"kind":"OPEN"}'
```

```json
{
  "id": "0195c600-0000-7000-8000-000000000002",
  "name": "Partners LATAM",
  "isDefault": false,
  "version": 2,
  "stages": [
    {
      "id": "0195c610-0000-7000-8000-000000000010",
      "name": "Contacto",
      "position": 1,
      "defaultProbability": 20,
      "kind": "OPEN",
      "version": 1
    },
    {
      "id": "0195c610-0000-7000-8000-000000000012",
      "name": "Negociación",
      "position": 2,
      "defaultProbability": 70,
      "kind": "OPEN",
      "version": 1
    }
  ]
}
```

### 36. PUT /api/crm/v1/pipelines/:id/stages/order

- **Permiso:** `crm:pipelines.write`. **CSRF:** sí.
- **Body:** `{ "stageIds": UUID[] }` (1–30). **Debe contener exactamente las etapas del pipeline**, sin repetidos; si no: **422** `stageIds debe contener exactamente las etapas del pipeline`.
- **Respuesta:** `200` pipeline con el nuevo orden.

```bash
curl -s -X PUT "$CRM/pipelines/0195c600-0000-7000-8000-000000000002/stages/order" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" \
  -H 'Content-Type: application/json' -d '{"stageIds":["0195c610-0000-7000-8000-000000000012","0195c610-0000-7000-8000-000000000010"]}'
```

```json
{
  "id": "0195c600-0000-7000-8000-000000000002",
  "name": "Partners LATAM",
  "isDefault": false,
  "version": 2,
  "stages": [
    {
      "id": "0195c610-0000-7000-8000-000000000012",
      "name": "Negociación",
      "position": 1,
      "defaultProbability": 70,
      "kind": "OPEN",
      "version": 1
    },
    {
      "id": "0195c610-0000-7000-8000-000000000010",
      "name": "Contacto",
      "position": 2,
      "defaultProbability": 20,
      "kind": "OPEN",
      "version": 1
    }
  ]
}
```

### 37. PATCH /api/crm/v1/pipelines/:id/stages/:stageId

- **Permiso:** `crm:pipelines.write`. **CSRF:** sí. **Versión:** `If-Match` o `version` de la **etapa**.
- **Body:** `name`, `defaultProbability`, `kind` (opcionales), `version`.
- **Respuesta:** `200` pipeline. **409** versión de la etapa; **404** etapa.

```bash
curl -s -X PATCH "$CRM/pipelines/0195c600-0000-7000-8000-000000000002/stages/0195c610-0000-7000-8000-000000000012" \
  -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" -H 'If-Match: "1"' -H 'Content-Type: application/json' -d '{"defaultProbability":75}'
```

```json
{
  "id": "0195c600-0000-7000-8000-000000000002",
  "name": "Partners LATAM",
  "isDefault": false,
  "version": 2,
  "stages": [
    {
      "id": "0195c610-0000-7000-8000-000000000012",
      "name": "Negociación",
      "position": 1,
      "defaultProbability": 75,
      "kind": "OPEN",
      "version": 2
    }
  ]
}
```

### 38. DELETE /api/crm/v1/pipelines/:id/stages/:stageId

- **Permiso:** `crm:pipelines.write`. **CSRF:** sí.
- **Respuesta:** `204`. **409** `La etapa tiene deals; muévalos antes de eliminarla` o `No se puede eliminar la única etapa`. **404** `Etapa no encontrada`.

```bash
curl -i -X DELETE "$CRM/pipelines/0195c600-0000-7000-8000-000000000002/stages/0195c610-0000-7000-8000-000000000012" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN"
```

```http
HTTP/1.1 204 No Content
```

---

## Etiquetas

Las etiquetas son globales. El nombre es único (restricción en base de datos y respuesta 409 si se repite).

### 39. GET /api/crm/v1/tags

- **Permiso:** `crm:contacts.read` **o** `crm:companies.read` **o** `crm:deals.read`.
- **Query (opcional):** `limit` (1–100), `cursor`, `q` (nombre contiene). Ordenadas por nombre.
- **Respuesta:** con `limit` o `cursor`: `200 { items, nextCursor }`. Sin ellos (modo compatible): `200 Tag[]` con hasta **500** etiquetas y, si hay más, el header `X-Next-Cursor` (se continúa con `?cursor=<valor>&limit=…`).

```bash
curl -s "$CRM/tags" -H "$H_COOKIE"
```

```json
[
  { "id": "0195c500-0000-7000-8000-000000000001", "name": "VIP", "color": "#f59e0b" },
  { "id": "0195c500-0000-7000-8000-000000000002", "name": "Partner", "color": null }
]
```

### 40. POST /api/crm/v1/tags

- **Permiso:** `crm:contacts.write` **o** `crm:companies.write` **o** `crm:deals.write`. **CSRF:** sí.
- **Body:** `name` (1–60, req.), `color` (`#rrggbb`, opcional).
- **Respuesta:** `201 Tag`. **409** `Ya existe una etiqueta con ese nombre`.

```bash
curl -s -X POST "$CRM/tags" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN" -H 'Content-Type: application/json' -d '{"name":"Estratégico","color":"#2563eb"}'
```

```json
{ "id": "0195c500-0000-7000-8000-000000000003", "name": "Estratégico", "color": "#2563eb" }
```

### 41. DELETE /api/crm/v1/tags/:id

- **Permiso:** `crm:contacts.write` **o** `crm:companies.write` **o** `crm:deals.write`. **CSRF:** sí.
- **Efecto:** elimina la etiqueta y la **desasocia** de contactos, empresas y deals.
- **Respuesta:** `204`. **404** `Etiqueta no encontrada`.

```bash
curl -i -X DELETE "$CRM/tags/0195c500-0000-7000-8000-000000000003" -H "$H_COOKIE" -H "$H_CSRF" -H "$H_ORIGIN"
```

```http
HTTP/1.1 204 No Content
```

---

## Códigos de error por tipo

| Código | Cuándo                                                                                                                           |
| ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 400    | Validación Zod, UUID inválido, `sort` no permitido, `cursor` inválido, `If-Match` mal formado, `If-Match` y `version` distintos. |
| 401    | Sin sesión (`Sesión requerida`) o sesión inválida.                                                                               |
| 403    | `Token CSRF inválido` o `Permisos insuficientes`.                                                                                |
| 404    | Recurso inexistente o borrado lógicamente.                                                                                       |
| 409    | Conflicto de versión, email o nombre duplicado, o restricción de borrado (pipeline con deals, etapa con deals, última etapa).    |
| 413    | Import: archivo o número de filas por encima del límite.                                                                         |
| 415    | Import con `Content-Type` distinto de `text/csv`.                                                                                |
| 422    | Referencia inexistente (empresa, contacto, deal, etiqueta, etapa de otro pipeline) o `stageIds` incompleto.                      |
| 428    | Falta la versión esperada en una edición.                                                                                        |
| 429    | Rate limit (`RATE_LIMIT_MAX` por ventana por IP; valor por defecto 600/60 s).                                                    |

---

## Auditoría de datos (montada por `@konnectere/bff-kit`)

Solo con `DATA_AUDIT_ENABLED=true`. Son M2M (header `X-Api-Key` contra `SERVICE_API_KEYS`; sin sesión ni CSRF); los consume admin-bff. No están en el conteo de 41.

| Método y ruta                                                    | Descripción                                                                                                                                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/crm/v1/internal/data-audit`                            | Cambios de `data_audit_log`, más recientes primero. Query: `table`, `recordId`, `actor`, `traceId`, `from`, `to`, `before`, `limit` (máx. 500). `{ items, nextBefore? }`. |
| `GET /api/crm/v1/internal/data-audit/records/:table/:id/history` | Historial de un registro con el diff campo a campo.                                                                                                                       |
| `POST /api/crm/v1/internal/data-audit/verify`                    | Body opcional `{ table, recordId, fromSeq }`; verifica cadenas y filas vivas. `{ ok, checked, failure?, brokenAtSeq? }`.                                                  |

Errores: `401` (clave ausente o inválida), `400` (parámetro inválido). Las mutaciones del CRM aceptan además `X-Change-Reason` (o `reason` en el cuerpo) para dejar el motivo del cambio.
