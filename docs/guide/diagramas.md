# Diagramas de konnectere-crm-bff

Mermaid. Reflejan `src/common` (concurrencia, contexto, errores), `src/integrations` (outbox, notifier, audit), `src/contacts/contact-import.service.ts` y `prisma/schema.prisma`.

## 1. Escritura con sesión, CSRF, permiso y concurrencia optimista

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant SH as Shell (CRM web)
    participant CR as crm-bff
    participant ST as Redis (sesión de auth-bff)
    participant DB as Postgres (crm)

    U->>SH: Edita un contacto (versión 3 en pantalla)
    SH->>CR: PATCH /api/crm/v1/contacts/:id<br/>Cookie knx_sid + Origin + X-CSRF-Token + If-Match: "3"
    CR->>ST: SessionGuard (APP_GUARD): GET knx:sess:<sid>
    CR->>CR: CsrfGuard (sólo métodos no seguros): Origin permitido + double-submit
    CR->>CR: PermissionsGuard: crm:contacts.write
    CR->>CR: parseOrBadRequest (Zod .strict())
    CR->>CR: expectedVersion(If-Match, body.version) → 3
    CR->>DB: BEGIN
    CR->>DB: UPDATE contact SET ..., version = version + 1<br/>WHERE id = :id AND deletedAt IS NULL AND version = 3
    alt filas = 1
        CR->>DB: INSERT outbox_event (AUDIT crm.contact.update)
        CR->>DB: COMMIT
        CR-->>SH: 200 contacto (version 4)
    else filas = 0 y el registro existe
        CR->>DB: SELECT version
        CR-->>SH: 409 El contacto fue modificado por otro usuario
    else filas = 0 y no existe o está borrado
        CR-->>SH: 404 Contacto no encontrado
    end
    Note over CR: Sin If-Match ni version: 428 antes de tocar la base.
```

## 2. Notificación y auditoría por outbox (asíncrono)

```mermaid
sequenceDiagram
    autonumber
    participant CR as crm-bff (operación)
    participant OB as outbox_event
    participant WK as Worker del outbox (advisory lock)
    participant CT as konnectere-content<br/>POST /internal/messages
    participant AD as konnectere-admin-bff<br/>POST /internal/audit-events

    CR->>OB: INSERT en la MISMA transacción que la operación<br/>(kind AUDIT; los eventos crm.* van a la tabla event_outbox; idempotencyKey UNIQUE)
    CR-->>CR: Responde al usuario sin esperar al destino

    loop cada OUTBOX_POLL_SECONDS
        WK->>OB: pg_try_advisory_lock; SELECT PENDING con nextAttemptAt <= now
        alt kind = NOTIFICATION (deprecado, sólo filas en vuelo)
            WK->>CT: POST (X-Api-Key, Idempotency-Key = idempotencyKey)<br/>channel inbox, userIds [owner]
            CT-->>WK: 201 / 200 (duplicado)
        else kind = AUDIT
            WK->>AD: POST (X-Api-Key, Idempotency-Key)
            AD-->>WK: 201 / 200 (duplicado) / 409
        end
        alt entregado (2xx)
            WK->>OB: status = SENT, sentAt = now
        else 5xx, red, 401, 403, 404, 408, 429
            WK->>OB: attempts + 1, nextAttemptAt = backoff, lastError
            Note over WK,OB: Si attempts >= OUTBOX_MAX_ATTEMPTS → DEAD
        else 4xx de contrato
            WK->>OB: status = DEAD (sin reintentos)
        end
    end
```

Un escaneo independiente (`OVERDUE_SCAN_SECONDS`) emite `crm.activity.overdue` (cola `event_outbox`) por cada actividad vencida no automática, marcando `overdueNotifiedAt` para no repetirla.

## 3. Importación CSV en streaming

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant CR as crm-bff /contacts/import
    participant DB as Postgres (crm)

    U->>CR: POST /api/crm/v1/contacts/import<br/>Content-Type: text/csv (stream)
    CR->>CR: Content-Type debe ser text/csv (si no, 415)
    CR->>CR: Límite de bytes IMPORT_MAX_BYTES (si lo supera, 413)
    loop por cada fila (stream)
        CR->>CR: Alias de encabezados (nombre→name, correo→email, ...)
        CR->>CR: Zod importRowSchema (email normalizado)
        alt fila inválida
            CR->>CR: Registra error {row, field, message} (hasta IMPORT_MAX_REPORTED_ERRORS)
        else email existente
            CR->>DB: UPDATE contact (si cambió) → updated / unchanged
        else email nuevo
            CR->>DB: Crea empresa y etiquetas faltantes; INSERT contact → created
        end
        Note over CR: Si las filas superan IMPORT_MAX_ROWS → 413 y la importación se corta.
    end
    CR-->>U: 200 ImportReport { total, created, updated, unchanged, failed, errors, errorsTruncated }
```

## 4. Modelo de datos (Prisma)

```mermaid
erDiagram
    COMPANY ||--o{ CONTACT : "emplea"
    COMPANY ||--o{ DEAL : "tiene"
    COMPANY ||--o{ ACTIVITY : "registra"
    CONTACT ||--o{ DEAL : "participa"
    CONTACT ||--o{ ACTIVITY : "registra"
    PIPELINE ||--o{ STAGE : "ordena"
    PIPELINE ||--o{ DEAL : "contiene"
    STAGE ||--o{ DEAL : "ubica"
    DEAL ||--o{ ACTIVITY : "registra"
    COMPANY }o--o{ TAG : "_CompanyToTag"
    CONTACT }o--o{ TAG : "_ContactToTag"
    DEAL }o--o{ TAG : "_DealToTag"

    COMPANY {
        uuid id PK
        string name
        string taxId
        enum size "MICRO | SMALL | MEDIUM | LARGE | ENTERPRISE"
        char country "2"
        string ownerId
        int version "concurrencia optimista"
        timestamptz deletedAt "borrado lógico"
    }
    CONTACT {
        uuid id PK
        string name
        string email UK "minúsculas, único global"
        string phone
        uuid companyId FK "nullable"
        string ownerId
        int version
        timestamptz deletedAt
    }
    TAG {
        uuid id PK
        string name UK "max 60"
        string color "#rrggbb"
    }
    PIPELINE {
        uuid id PK
        string name
        bool isDefault
        int version
        timestamptz deletedAt
    }
    STAGE {
        uuid id PK
        uuid pipelineId FK
        string name
        int position
        int defaultProbability
        enum kind "OPEN | WON | LOST"
        int version
    }
    DEAL {
        uuid id PK
        string title
        decimal amount "18,2"
        char currency "3"
        uuid pipelineId FK
        uuid stageId FK
        int probability
        date expectedCloseDate
        timestamptz closedAt
        uuid companyId FK "nullable"
        uuid contactId FK "nullable"
        int version
        timestamptz deletedAt
    }
    ACTIVITY {
        uuid id PK
        enum type "CALL | MEETING | TASK | NOTE"
        string subject
        string notes
        timestamptz dueAt
        timestamptz completedAt
        bool system "automática"
        timestamptz overdueNotifiedAt
        uuid companyId FK "nullable"
        uuid contactId FK "nullable"
        uuid dealId FK "nullable"
        int version
    }
    OUTBOX_EVENT {
        uuid id PK
        enum kind "NOTIFICATION | AUDIT"
        json payload
        string idempotencyKey UK
        enum status "PENDING | SENT | DEAD"
        int attempts
        timestamptz nextAttemptAt
        string lastError
    }
```

`OUTBOX_EVENT` no tiene relación con las entidades de negocio: sólo guarda el payload y el estado de entrega. Los atributos usan los nombres de campo de Prisma (el schema no mapea columnas, sólo tablas). Las relaciones de etiquetas son las tablas implícitas de Prisma (`_CompanyToTag`, `_ContactToTag`, `_DealToTag`).
