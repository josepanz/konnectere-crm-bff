# Guía técnica de konnectere-crm-bff

BFF del módulo CRM de Konnectere: contactos, empresas, deals con pipelines y etapas, actividades, etiquetas, importación
y exportación CSV, KPIs del tablero y entrega asíncrona de notificaciones y auditoría por outbox.

Base de la API: `/api/crm/v1`. Puerto local: `3003`.

## Índice

| Documento                                  | Contenido                                                                                                                                                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [endpoints.md](./endpoints.md)             | Los 41 endpoints (39 de negocio y 2 de health, más los 3 de auditoría de datos): permisos, CSRF, concurrencia (`If-Match`/`version`, 428), body y query, respuestas, errores y ejemplos curl. |
| [configuracion.md](./configuracion.md)     | Cada variable de entorno, adaptadores de notifier y audit (`none`, `log`, `http`), importación, outbox y tareas programadas.                                                                  |
| [implementacion.md](./implementacion.md)   | Local (Docker y pnpm), migraciones y seed, despliegue con kustomize, integración M2M con content y admin, y alta de un endpoint.                                                              |
| [diagramas.md](./diagramas.md)             | Escritura con concurrencia optimista, outbox asíncrono, importación en streaming y ER desde Prisma.                                                                                           |
| [un-solo-proceso.md](./un-solo-proceso.md) | `createApp` / `AppModule` / `loadConfig` exportados (`./app`) para alojar este BFF junto a otros en un mismo proceso (free-tier), y riesgos de convivencia.                                   |
| [troubleshooting.md](./troubleshooting.md) | Errores reales de configuración, sesión, versiones, datos, CSV, outbox (con consultas SQL), migraciones y despliegue, más inconsistencias.                                                    |

## Lectura rápida

- Toda la API exige sesión (`knx_sid`) y permiso `crm:*`; `/health` es público.
- Editar exige la versión: `If-Match: "<versión>"` o `version` en el body. Sin ella: **428**.
- Las notificaciones y la auditoría salen por outbox: una caída de content o admin no pierde eventos, los reintenta.

## Fuentes

- Código: `src/*/*.controller.ts`, `src/*/*.dto.ts`, `src/*/*.service.ts`, `src/integrations`, `prisma/schema.prisma`.
- Decisiones: `konnectere-platform/docs/adr` (0004 sesión, 0005 permisos, 0013 migraciones).
- Contrato resumido ya existente: [`../../README.md`](../../README.md).
