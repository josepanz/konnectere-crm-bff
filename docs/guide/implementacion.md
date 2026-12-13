# Implementación de konnectere-crm-bff

Guía paso a paso: levantar en local, migrar y sembrar, desplegar en Kubernetes, integrar con content y admin por M2M y agregar un endpoint.

Referencias: [ADR 0013](https://github.com/josepanz/konnectere-platform/blob/develop/docs/adr/0013-migraciones-como-job-e-imagen-minima.md),
[ADR 0004](https://github.com/josepanz/konnectere-platform/blob/develop/docs/adr/0004-sesion-redis-cookie-csrf.md),
[ADR 0005](https://github.com/josepanz/konnectere-platform/blob/develop/docs/adr/0005-permisos.md).

---

## 1. Requisitos

| Herramienta                                   | Versión     | Para qué                                                                                                    |
| --------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------- |
| Node.js                                       | `>= 24`     | Runtime.                                                                                                    |
| pnpm                                          | `12.29.0`   | **Único gestor de paquetes.**                                                                               |
| Docker Desktop                                | reciente    | Stack local (opcional para `pnpm dev`).                                                                     |
| GitHub CLI (`gh`)                             | autenticado | Token `read:packages` para `@josepanz/*`.                                                                   |
| `konnectere-auth-bff`                         | corriendo   | Emite las sesiones que este BFF lee.                                                                        |
| `konnectere-content` y `konnectere-admin-bff` | opcionales  | Destinos de notificaciones y auditoría si los adaptadores son `http`. Con `log` o `none` no son necesarios. |
| PostgreSQL con `pg_trgm`                      | —           | La migración la crea (`CREATE EXTENSION IF NOT EXISTS pg_trgm`). El rol debe poder crear extensiones.       |

---

## 2. Levantar en local

### 2.1 Infraestructura

```bash
cd ../konnectere-platform/compose
docker compose --profile infra --profile idp up -d
```

### 2.2 Dependencias y configuración

```bash
cd konnectere-crm-bff
env "npm_config_//npm.pkg.github.com/:_authToken=$(gh auth token)" pnpm install
cp .env.template .env
```

En `.env`: `DATABASE_URL` a una base `konnectere_crm` propia, `SESSION_STRATEGY` y `REDIS_URL` iguales a los de auth-bff, y los adaptadores (`NOTIFIER_ADAPTER`, `AUDIT_ADAPTER`). Para empezar, `log` en ambos.

### 2.3 Migrar y sembrar

```bash
pnpm db:migrate                       # prisma migrate deploy
SEED_OWNER_ID=<userId de tu sesión> pnpm db:seed
```

`db:seed` (`dist/cli/seed.js`) carga empresas, contactos, pipelines, deals y actividades **ficticios**. Es idempotente: si ya hay empresas no hace nada (`--force` agrega igualmente). Se niega con `NODE_ENV=production`. `SEED_OWNER_ID` es el `userId` que figurará como owner de los datos; por defecto, `seed-owner`.

### 2.4 Ejecutar

```bash
pnpm dev                 # tsc --watch + node --watch dist/main.js
# o: pnpm build && pnpm start
```

```bash
curl -s http://localhost:3003/api/crm/v1/health
curl -s http://localhost:3003/api/crm/v1/health/ready
```

Las rutas de negocio requieren cookie `knx_sid` de una sesión con permisos `crm:*`. Swagger: `http://localhost:3003/api/crm/v1/docs` si `SWAGGER_ENABLED=true`.

### 2.5 Contenedor

```bash
NPM_TOKEN=$(gh auth token) docker compose up --build
```

Puerto del host `3003` → contenedor `3000`.

### 2.6 Pruebas

```bash
pnpm lint
pnpm typecheck
pnpm test                                                # unit, integración y e2e con cobertura
pnpm exec vitest run --project e2e test/e2e/crm.e2e.test.ts
```

`test/support/harness.ts` levanta la app con fakes (Redis en memoria, usuarios con permisos a medida con `h.user(...)` y `h.as(user)`). La suite e2e cubre CSRF, permisos, concurrencia optimista, import y export CSV, pipelines y KPIs.

---

## 3. Migraciones (ADR 0013)

- El runtime **no migra**. La migración corre con el target `migrate` de la misma imagen (`prisma migrate deploy`), publicado como `ghcr.io/josepanz/konnectere-crm-bff-migrate`.
- En Kubernetes es un **Job** (`k8s/components/migrate`). El pipeline borra el Job anterior, aplica sólo el Job, espera a que termine y después aplica el resto. Si falla, el Deployment no cambia.
- **Expandir/contraer**: el rollout convive versiones. Las migraciones deben ser compatibles con la versión previa.
- Migraciones nuevas sólo con `pnpm db:migrate:dev` en local. No resetear bases compartidas.

La migración inicial (`20261212000000_init`) crea las tablas `tag`, `company`, `contact`, `pipeline`, `stage`, `deal`, `activity` y `outbox_event`, y la extensión `pg_trgm` con índices GIN para búsqueda.

---

## 4. Desplegar en Kubernetes con kustomize

### 4.1 Estructura

```
k8s/
  base/                            Deployment, Service, HPA, PDB, NetworkPolicy, ConfigMap, ServiceAccount, secret.example.yaml
  components/migrate/              Job de migración y NetworkPolicy (DNS y 5432)
  overlays/develop|qa|production/  resources: ../../base ; components: ../../components/migrate
```

### 4.2 Secret (fuera del repo)

Crear `konnectere-crm-bff-secrets` con las claves de `k8s/base/secret.example.yaml`: `DATABASE_URL`, `REDIS_URL`, `NOTIFIER_API_KEY` y `AUDIT_API_KEY` (si los adaptadores son `http`). **No commitear valores.**

### 4.3 Orden de despliegue (manual, equivalente al pipeline)

1. `kubectl delete job konnectere-crm-bff-migrate --ignore-not-found`
2. Aplicar sólo el documento `Job` del render (`kubectl kustomize k8s/overlays/<env> > "$(mktemp)"`) y `kubectl wait --for=condition=complete job/konnectere-crm-bff-migrate --timeout=300s`.
3. `kubectl apply -k k8s/overlays/<env>`
4. `kubectl rollout status deployment/konnectere-crm-bff`

El pipeline (`deploy.yml`) hace este orden. Un `apply -k` suelto aplica Job y Deployment a la vez.

### 4.4 Consideraciones de red

- **Egreso** a `konnectere-content` (`NOTIFIER_URL`) y a `konnectere-admin-bff` (`AUDIT_URL`) debe estar permitido por la NetworkPolicy.
- Los eventos que no llegan quedan en `outbox_event` y se reintentan: una caída de content o admin no pierde datos, sólo retrasa las entregas.

---

## 5. Integrarse con otros BFF por M2M

El CRM es **consumidor** M2M: no expone `/internal/*`. Habla con dos servicios, cada uno con su clave:

| Destino                | Adaptador               | Variables del CRM                  | Qué recibe                                                                     |
| ---------------------- | ----------------------- | ---------------------------------- | ------------------------------------------------------------------------------ |
| `konnectere-content`   | `NOTIFIER_ADAPTER=http` | `NOTIFIER_URL`, `NOTIFIER_API_KEY` | `POST /internal/messages` canal `inbox`, con `Idempotency-Key` determinística. |
| `konnectere-admin-bff` | `AUDIT_ADAPTER=http`    | `AUDIT_URL`, `AUDIT_API_KEY`       | `POST /internal/audit-events` con `Idempotency-Key`.                           |

Pasos para conectar un destino nuevo:

1. **En el destino**: generar la clave y su hash, y agregarla a su `SERVICE_API_KEYS` con el id `crm`:
   ```bash
   read -rs KEY && printf '%s' "$KEY" | sha256sum | cut -d' ' -f1 && unset KEY
   ```
2. **En el CRM**: cambiar el adaptador a `http`, poner la URL **completa** del endpoint y la clave en claro.
3. **Probar** con una notificación real: asignar un deal a otro usuario (`POST /deals` con `ownerId` distinto). Esperar el worker del outbox (`OUTBOX_POLL_SECONDS`) y confirmar la entrega en content.
4. **Idempotencia**: cada envío lleva una clave estable (por ejemplo `crm.deal-assigned:<dealId>:<version>`). Repetir el envío con la misma clave devuelve `200` (duplicado), no crea otro mensaje.
5. **Errores**: `5xx`, `408`, `429` y red se reintentan con backoff hasta `OUTBOX_MAX_ATTEMPTS`; el resto de `4xx` marca la fila como `DEAD` sin reintentos. Revisar `outbox_event` en esos casos.

Cliente de ejemplo del adaptador (TypeScript, sin dependencias):

```ts
export async function postInternal(
  url: string,
  apiKey: string,
  key: string,
  body: unknown,
): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'idempotency-key': key, // 8-128 caracteres: letras, números, . _ : -
      'x-source-service': 'crm',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3000),
  });
}
```

---

## 6. Agregar un endpoint nuevo (patrón del repo)

Patrón: **controller** (decoradores y `@RequirePermissions`; el guard global ya exige sesión y CSRF) → **DTO** (Zod `.strict()` + `parseOrBadRequest`) → **service** (reglas, transacción, auditoría con `integrations.audit`) → **module** (registrar el servicio) → **test e2e** con el harness.

El ejemplo es **ilustrativo** (no existe en el repo). Agrega `PATCH /api/crm/v1/tags/:id` para renombrar o recolorear una etiqueta. Hoy `tags.controller.ts` no tiene servicio: el ejemplo lo introduce para seguir el patrón del resto de módulos.

### 6.1 DTO (`src/tags/tag.dto.ts`, nuevo)

```ts
import { z } from 'zod';

export const renameTagSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'color hexadecimal #rrggbb')
      .nullable()
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'sin cambios' });

export type RenameTag = z.infer<typeof renameTagSchema>;
```

### 6.2 Service (`src/tags/tags.service.ts`, nuevo)

```ts
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { Ctx } from '../common/ctx.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RenameTag } from './tag.dto.js';

@Injectable()
export class TagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
  ) {}

  async rename(ctx: Ctx, id: string, input: RenameTag) {
    let tag;
    try {
      tag = await this.prisma.tag.update({ where: { id }, data: input });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') throw new NotFoundException('Etiqueta no encontrada');
        if (error.code === 'P2002')
          throw new ConflictException('Ya existe una etiqueta con ese nombre');
      }
      throw error;
    }
    await this.integrations.audit(ctx, 'crm.tag.update', { type: 'tag', id });
    return tag;
  }
}
```

> Ajustar el import de `Prisma` a la ruta real del cliente generado que usan los servicios vecinos (`src/generated/prisma/client.js`).

### 6.3 Controller (`src/tags/tags.controller.ts`)

Agregar al `TagsController` (ya tiene `@Controller('tags')`):

```ts
@Patch(':id')
@RequirePermissions('crm:contacts.write', 'crm:companies.write', 'crm:deals.write')
@ApiOperation({ summary: 'Renombra o cambia el color de una etiqueta' })
rename(
  @CurrentCtx() ctx: Ctx,
  @Param('id', ParseUUIDPipe) id: string,
  @Body() body: unknown,
) {
  return this.tags.rename(ctx, id, parseOrBadRequest(renameTagSchema, body));
}
```

Inyectar `TagsService` en el constructor y registrarlo en `src/tags/tags.module.ts`:

```ts
@Module({ controllers: [TagsController], providers: [TagsService] })
export class TagsModule {}
```

`IntegrationsService` es global (`@Global()` en `IntegrationsModule`), así que no hace falta importarlo.

Respuestas: `200 Tag` · `400` validación o `sin cambios` · `401` sin sesión · `403` CSRF o permiso · `404` `Etiqueta no encontrada` · `409` `Ya existe una etiqueta con ese nombre`.

### 6.4 Test e2e (`test/e2e/crm.e2e.test.ts`)

Con `admin` y `viewer` creados en `beforeEach`:

```ts
it('tags: renombrar, validar y devolver 409 si el nombre ya existe', async () => {
  const a = h.as(admin);
  const vip = (await a.post('/tags').send({ name: 'VIP' }).expect(201)).body;
  await a.post('/tags').send({ name: 'Partner' }).expect(201);

  const ok = await a.patch(`/tags/${vip.id}`).send({ color: '#f59e0b' }).expect(200);
  expect(ok.body).toMatchObject({ id: vip.id, name: 'VIP', color: '#f59e0b' });

  await a.patch(`/tags/${vip.id}`).send({ name: 'Partner' }).expect(409);
  await a.patch(`/tags/${vip.id}`).send({}).expect(400);
  await a.patch(`/tags/${vip.id}`).send({ color: 'rojo' }).expect(400);
  await a.patch(`/tags/${NIL}`).send({ name: 'Nada' }).expect(404);
  await h.as(viewer).patch(`/tags/${vip.id}`).send({ name: 'X' }).expect(403);
});
```

Ejecutar:

```bash
pnpm exec vitest run --project e2e test/e2e/crm.e2e.test.ts
pnpm lint && pnpm typecheck
```

Antes del PR: agregar el endpoint a `docs/guide/endpoints.md` (índice, sección y conteo) y usar un commit `feat:` (Conventional Commits).
