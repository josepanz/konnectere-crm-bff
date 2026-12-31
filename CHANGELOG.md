## [2.0.0](https://github.com/konnectere/konnectere-crm-bff/compare/v1.8.0...v2.0.0) (2026-12-31)

### ⚠ BREAKING CHANGES

* **crm:** users without the new crm:<resource>.read.all and
  write.all permissions only see and modify their own records. Grant them
  to managers and viewers that must keep the global view.

### Features

* **contacts:** limita por usuario el export e import de contactos ([8a01c74](https://github.com/konnectere/konnectere-crm-bff/commit/8a01c7483d9e3d2de5f6fa8fbbf54eb5f7add897))

### Bug Fixes

* **crm:** scope companies, contacts, deals and activities to their owner ([ed2c15a](https://github.com/konnectere/konnectere-crm-bff/commit/ed2c15a23ce52c2da52d63cc93b4a222a2561aeb))

## [2.0.0-next.1](https://github.com/konnectere/konnectere-crm-bff/compare/v1.8.0...v2.0.0-next.1) (2026-12-31)

### ⚠ BREAKING CHANGES

* **crm:** users without the new crm:<resource>.read.all and
  write.all permissions only see and modify their own records. Grant them
  to managers and viewers that must keep the global view.

### Features

* **contacts:** limita por usuario el export e import de contactos ([8a01c74](https://github.com/konnectere/konnectere-crm-bff/commit/8a01c7483d9e3d2de5f6fa8fbbf54eb5f7add897))

### Bug Fixes

* **crm:** scope companies, contacts, deals and activities to their owner ([ed2c15a](https://github.com/konnectere/konnectere-crm-bff/commit/ed2c15a23ce52c2da52d63cc93b4a222a2561aeb))

## [2.0.0-beta.1](https://github.com/konnectere/konnectere-crm-bff/compare/v1.8.0...v2.0.0-beta.1) (2026-12-31)

### ⚠ BREAKING CHANGES

* **crm:** users without the new crm:<resource>.read.all and
  write.all permissions only see and modify their own records. Grant them
  to managers and viewers that must keep the global view.

### Features

* **contacts:** limita por usuario el export e import de contactos ([8a01c74](https://github.com/konnectere/konnectere-crm-bff/commit/8a01c7483d9e3d2de5f6fa8fbbf54eb5f7add897))

### Bug Fixes

* **crm:** scope companies, contacts, deals and activities to their owner ([ed2c15a](https://github.com/konnectere/konnectere-crm-bff/commit/ed2c15a23ce52c2da52d63cc93b4a222a2561aeb))

## [1.8.0](https://github.com/josepanz/konnectere-crm-bff/compare/v1.7.0...v1.8.0) (2026-12-24)

### Features

* **cookies:** sesión __Host-<prefijo>_sid con bff-kit 1.16 ([69b694e](https://github.com/josepanz/konnectere-crm-bff/commit/69b694ea65a3da66e90372926a9e073f785699e3))

## [1.8.0-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.7.0...v1.8.0-next.1) (2026-12-24)

### Features

* **cookies:** sesión __Host-<prefijo>_sid con bff-kit 1.16 ([69b694e](https://github.com/josepanz/konnectere-crm-bff/commit/69b694ea65a3da66e90372926a9e073f785699e3))

## [1.8.0-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.7.0...v1.8.0-beta.1) (2026-12-24)

### Features

* **cookies:** sesión __Host-<prefijo>_sid con bff-kit 1.16 ([69b694e](https://github.com/josepanz/konnectere-crm-bff/commit/69b694ea65a3da66e90372926a9e073f785699e3))

## [1.7.0](https://github.com/josepanz/konnectere-crm-bff/compare/v1.6.0...v1.7.0) (2026-12-22)

### Features

* **session:** cookies con prefijo configurable y validación de origen ([218319e](https://github.com/josepanz/konnectere-crm-bff/commit/218319ea805dc836f875d4e345f8b2bf9c2e550c))

### Bug Fixes

* **deps:** mysql2 >=3.25.0 por GHSA-f763-mv98-7rv9 (transitiva de prisma) ([1d72330](https://github.com/josepanz/konnectere-crm-bff/commit/1d723306c2653a7443fbf03efa9e7ff3fda74ddf))

## [1.7.0-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.6.0...v1.7.0-next.1) (2026-12-22)

### Features

* **session:** cookies con prefijo configurable y validación de origen ([218319e](https://github.com/josepanz/konnectere-crm-bff/commit/218319ea805dc836f875d4e345f8b2bf9c2e550c))

### Bug Fixes

* **deps:** mysql2 >=3.25.0 por GHSA-f763-mv98-7rv9 (transitiva de prisma) ([1d72330](https://github.com/josepanz/konnectere-crm-bff/commit/1d723306c2653a7443fbf03efa9e7ff3fda74ddf))

## [1.7.0-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.6.0...v1.7.0-beta.1) (2026-12-22)

### Features

* **session:** cookies con prefijo configurable y validación de origen ([218319e](https://github.com/josepanz/konnectere-crm-bff/commit/218319ea805dc836f875d4e345f8b2bf9c2e550c))

### Bug Fixes

* **deps:** mysql2 >=3.25.0 por GHSA-f763-mv98-7rv9 (transitiva de prisma) ([1d72330](https://github.com/josepanz/konnectere-crm-bff/commit/1d723306c2653a7443fbf03efa9e7ff3fda74ddf))

## [1.6.0](https://github.com/josepanz/konnectere-crm-bff/compare/v1.5.1...v1.6.0) (2026-12-21)

### Features

* **app:** exponer createApp y AppModule para el modo de un solo proceso ([d26d448](https://github.com/josepanz/konnectere-crm-bff/commit/d26d448b3b7198c17cbd9a2112c7f44ce4b8e763))
* **observabilidad:** adoptar TelemetryModule opcional y traceId en los logs ([9b42778](https://github.com/josepanz/konnectere-crm-bff/commit/9b427789dac0b59968365fa71a1ad4298ca2863e))

## [1.6.0-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.5.1...v1.6.0-next.1) (2026-12-21)

### Features

* **app:** exponer createApp y AppModule para el modo de un solo proceso ([d26d448](https://github.com/josepanz/konnectere-crm-bff/commit/d26d448b3b7198c17cbd9a2112c7f44ce4b8e763))
* **observabilidad:** adoptar TelemetryModule opcional y traceId en los logs ([9b42778](https://github.com/josepanz/konnectere-crm-bff/commit/9b427789dac0b59968365fa71a1ad4298ca2863e))

## [1.6.0-beta.2](https://github.com/josepanz/konnectere-crm-bff/compare/v1.6.0-beta.1...v1.6.0-beta.2) (2026-12-20)

### Features

* **observabilidad:** adoptar TelemetryModule opcional y traceId en los logs ([9b42778](https://github.com/josepanz/konnectere-crm-bff/commit/9b427789dac0b59968365fa71a1ad4298ca2863e))

## [1.6.0-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.5.1...v1.6.0-beta.1) (2026-12-20)

### Features

* **app:** exponer createApp y AppModule para el modo de un solo proceso ([d26d448](https://github.com/josepanz/konnectere-crm-bff/commit/d26d448b3b7198c17cbd9a2112c7f44ce4b8e763))

## [1.5.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.5.0...v1.5.1) (2026-12-18)

### Bug Fixes

* **docker:** invalidar a diario la capa apk upgrade con OS_PATCH_EPOCH ([641b382](https://github.com/josepanz/konnectere-crm-bff/commit/641b382c315c63e0abf5ebc0b83478252672cae5))

## [1.5.1-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.5.0...v1.5.1-next.1) (2026-12-18)

### Bug Fixes

* **docker:** invalidar a diario la capa apk upgrade con OS_PATCH_EPOCH ([641b382](https://github.com/josepanz/konnectere-crm-bff/commit/641b382c315c63e0abf5ebc0b83478252672cae5))

## [1.5.1-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.5.0...v1.5.1-beta.1) (2026-12-18)

### Bug Fixes

* **docker:** invalidar a diario la capa apk upgrade con OS_PATCH_EPOCH ([641b382](https://github.com/josepanz/konnectere-crm-bff/commit/641b382c315c63e0abf5ebc0b83478252672cae5))

## [1.5.0](https://github.com/josepanz/konnectere-crm-bff/compare/v1.4.0...v1.5.0) (2026-12-18)

### Features

* **integrations:** emitir eventos crm.* al motor de reglas de content en lugar de avisos directos ([1c782de](https://github.com/josepanz/konnectere-crm-bff/commit/1c782de48c9019f56d8868de4ee8f83ce048cce7))
* **outbox:** sumar el tipo EVENT para eventos del motor de reglas ([5b472e4](https://github.com/josepanz/konnectere-crm-bff/commit/5b472e40a109564538017fd301fae1d5d5f18dfd))

### Bug Fixes

* **integrations:** cola event_outbox propia y entrega de avisos NOTIFICATION en vuelo ([2aecf68](https://github.com/josepanz/konnectere-crm-bff/commit/2aecf6806ecf9770d1e0d5e399dfdd32f94c8207))

## [1.5.0-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.4.0...v1.5.0-next.1) (2026-12-18)

### Features

* **integrations:** emitir eventos crm.* al motor de reglas de content en lugar de avisos directos ([1c782de](https://github.com/josepanz/konnectere-crm-bff/commit/1c782de48c9019f56d8868de4ee8f83ce048cce7))
* **outbox:** sumar el tipo EVENT para eventos del motor de reglas ([5b472e4](https://github.com/josepanz/konnectere-crm-bff/commit/5b472e40a109564538017fd301fae1d5d5f18dfd))

### Bug Fixes

* **integrations:** cola event_outbox propia y entrega de avisos NOTIFICATION en vuelo ([2aecf68](https://github.com/josepanz/konnectere-crm-bff/commit/2aecf6806ecf9770d1e0d5e399dfdd32f94c8207))

## [1.5.0-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.4.0...v1.5.0-beta.1) (2026-12-17)

### Features

* **integrations:** emitir eventos crm.* al motor de reglas de content en lugar de avisos directos ([1c782de](https://github.com/josepanz/konnectere-crm-bff/commit/1c782de48c9019f56d8868de4ee8f83ce048cce7))
* **outbox:** sumar el tipo EVENT para eventos del motor de reglas ([5b472e4](https://github.com/josepanz/konnectere-crm-bff/commit/5b472e40a109564538017fd301fae1d5d5f18dfd))

### Bug Fixes

* **integrations:** cola event_outbox propia y entrega de avisos NOTIFICATION en vuelo ([2aecf68](https://github.com/josepanz/konnectere-crm-bff/commit/2aecf6806ecf9770d1e0d5e399dfdd32f94c8207))

## [1.4.0](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.4...v1.4.0) (2026-12-13)

### Features

* **audit:** auditPrisma, DataAuditModule, relay, outbox y job de anclaje opcionales ([abe6581](https://github.com/josepanz/konnectere-crm-bff/commit/abe6581f22d8e26e7d13b9f69bfe8a6a94d71a0f))
* **db:** migración de auditoría de datos para el dominio CRM ([fb1c359](https://github.com/josepanz/konnectere-crm-bff/commit/fb1c3592e698cb4937040c649898e1f685531759))
* **k8s:** variables de auditoría y egress explícito hacia admin-bff ([6df8b30](https://github.com/josepanz/konnectere-crm-bff/commit/6df8b309d675f0ac3fbb42229734de673c5179c0))

### Bug Fixes

* **audit:** exceptuar /internal del CSRF global y motivo ASCII en el test ([60b178d](https://github.com/josepanz/konnectere-crm-bff/commit/60b178d129c45f1014d3aa35add967cbdcb72e06))

## [1.4.0-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.4...v1.4.0-next.1) (2026-12-13)

### Features

* **audit:** auditPrisma, DataAuditModule, relay, outbox y job de anclaje opcionales ([abe6581](https://github.com/josepanz/konnectere-crm-bff/commit/abe6581f22d8e26e7d13b9f69bfe8a6a94d71a0f))
* **db:** migración de auditoría de datos para el dominio CRM ([fb1c359](https://github.com/josepanz/konnectere-crm-bff/commit/fb1c3592e698cb4937040c649898e1f685531759))
* **k8s:** variables de auditoría y egress explícito hacia admin-bff ([6df8b30](https://github.com/josepanz/konnectere-crm-bff/commit/6df8b309d675f0ac3fbb42229734de673c5179c0))

### Bug Fixes

* **audit:** exceptuar /internal del CSRF global y motivo ASCII en el test ([60b178d](https://github.com/josepanz/konnectere-crm-bff/commit/60b178d129c45f1014d3aa35add967cbdcb72e06))

## [1.4.0-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.4...v1.4.0-beta.1) (2026-12-13)

### Features

* **audit:** auditPrisma, DataAuditModule, relay, outbox y job de anclaje opcionales ([abe6581](https://github.com/josepanz/konnectere-crm-bff/commit/abe6581f22d8e26e7d13b9f69bfe8a6a94d71a0f))
* **db:** migración de auditoría de datos para el dominio CRM ([fb1c359](https://github.com/josepanz/konnectere-crm-bff/commit/fb1c3592e698cb4937040c649898e1f685531759))
* **k8s:** variables de auditoría y egress explícito hacia admin-bff ([6df8b30](https://github.com/josepanz/konnectere-crm-bff/commit/6df8b309d675f0ac3fbb42229734de673c5179c0))

### Bug Fixes

* **audit:** exceptuar /internal del CSRF global y motivo ASCII en el test ([60b178d](https://github.com/josepanz/konnectere-crm-bff/commit/60b178d129c45f1014d3aa35add967cbdcb72e06))

## [1.3.4](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.3...v1.3.4) (2026-12-13)

### Bug Fixes

* DELETE exige If-Match, GET /tags paginable, purga y reintento 404 del outbox ([4e176b6](https://github.com/josepanz/konnectere-crm-bff/commit/4e176b61568aca125d7e82b321bd22e0341aa107))
* **deps:** toma bff-kit y contracts 1.8.0 de platform ([26dd1e7](https://github.com/josepanz/konnectere-crm-bff/commit/26dd1e7ab54c4d13a00c73d7680de1550b4fb7b8))
* **k8s:** configuracion de produccion explicita (notifier, purgas y claves M2M) ([ecd9721](https://github.com/josepanz/konnectere-crm-bff/commit/ecd9721837ae12a3980b305b7a43279d9ff05751))

## [1.3.4-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.3...v1.3.4-next.1) (2026-12-13)

### Bug Fixes

* DELETE exige If-Match, GET /tags paginable, purga y reintento 404 del outbox ([4e176b6](https://github.com/josepanz/konnectere-crm-bff/commit/4e176b61568aca125d7e82b321bd22e0341aa107))
* **deps:** toma bff-kit y contracts 1.8.0 de platform ([26dd1e7](https://github.com/josepanz/konnectere-crm-bff/commit/26dd1e7ab54c4d13a00c73d7680de1550b4fb7b8))
* **k8s:** configuracion de produccion explicita (notifier, purgas y claves M2M) ([ecd9721](https://github.com/josepanz/konnectere-crm-bff/commit/ecd9721837ae12a3980b305b7a43279d9ff05751))

## [1.3.4-beta.3](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.4-beta.2...v1.3.4-beta.3) (2026-12-13)

### Bug Fixes

* **deps:** toma bff-kit y contracts 1.8.0 de platform ([26dd1e7](https://github.com/josepanz/konnectere-crm-bff/commit/26dd1e7ab54c4d13a00c73d7680de1550b4fb7b8))

## [1.3.4-beta.2](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.4-beta.1...v1.3.4-beta.2) (2026-12-13)

### Bug Fixes

* **k8s:** configuracion de produccion explicita (notifier, purgas y claves M2M) ([ecd9721](https://github.com/josepanz/konnectere-crm-bff/commit/ecd9721837ae12a3980b305b7a43279d9ff05751))

## [1.3.4-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.3...v1.3.4-beta.1) (2026-12-13)

### Bug Fixes

* DELETE exige If-Match, GET /tags paginable, purga y reintento 404 del outbox ([4e176b6](https://github.com/josepanz/konnectere-crm-bff/commit/4e176b61568aca125d7e82b321bd22e0341aa107))

## [1.3.3](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.2...v1.3.3) (2026-12-13)

### Bug Fixes

* **k8s:** la NetworkPolicy permite el trafico entre servicios del ecosistema ([764b507](https://github.com/josepanz/konnectere-crm-bff/commit/764b5071135d0af333a58b448eb599386cb46f3a))

## [1.3.3-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.2...v1.3.3-next.1) (2026-12-13)

### Bug Fixes

* **k8s:** la NetworkPolicy permite el trafico entre servicios del ecosistema ([764b507](https://github.com/josepanz/konnectere-crm-bff/commit/764b5071135d0af333a58b448eb599386cb46f3a))

## [1.3.3-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.2...v1.3.3-beta.1) (2026-12-12)

### Bug Fixes

* **k8s:** la NetworkPolicy permite el trafico entre servicios del ecosistema ([764b507](https://github.com/josepanz/konnectere-crm-bff/commit/764b5071135d0af333a58b448eb599386cb46f3a))

## [1.3.2](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.1...v1.3.2) (2026-12-12)

### Bug Fixes

* **ci:** el deploy espera el Deployment en vez de rollout status -k ([dc5144d](https://github.com/josepanz/konnectere-crm-bff/commit/dc5144db4cb2b6b59d95919f296a4d0aceebb9d1))

## [1.3.2-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.1...v1.3.2-next.1) (2026-12-12)

### Bug Fixes

* **ci:** el deploy espera el Deployment en vez de rollout status -k ([dc5144d](https://github.com/josepanz/konnectere-crm-bff/commit/dc5144db4cb2b6b59d95919f296a4d0aceebb9d1))

## [1.3.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.0...v1.3.1) (2026-12-12)

### Bug Fixes

* **k8s:** ServiceAccount del Deployment y del Job de migracion, y plantilla de GitLab actualizada ([7161663](https://github.com/josepanz/konnectere-crm-bff/commit/716166383da90389e296181d03df358d4f6b3b54))

## [1.3.1-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.0...v1.3.1-next.1) (2026-12-12)

### Bug Fixes

* **k8s:** ServiceAccount del Deployment y del Job de migracion, y plantilla de GitLab actualizada ([7161663](https://github.com/josepanz/konnectere-crm-bff/commit/716166383da90389e296181d03df358d4f6b3b54))

## [1.3.0](https://github.com/josepanz/konnectere-crm-bff/compare/v1.2.0...v1.3.0) (2026-12-12)

### Features

* **docker:** imagen mínima con targets runtime y migrate, migraciones como Job (ADR 0013) ([39ef4fb](https://github.com/josepanz/konnectere-crm-bff/commit/39ef4fb4b3528bc513cbe3854e579ddeac3de18f))

### Bug Fixes

* **ci:** el job test de GitLab levanta Postgres (extensions.yml) y se alinea con la plantilla ([6f0a872](https://github.com/josepanz/konnectere-crm-bff/commit/6f0a8729fb49a401b0b1cb974c8e020d6b002a42))
* **ci:** plantilla de GitLab con HUSKY=0, alpine/k8s y secret npm en docker build ([c473cbd](https://github.com/josepanz/konnectere-crm-bff/commit/c473cbd8fb50ad8e074c902b05324115d8e78c5b))

## [1.3.0-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.2.0...v1.3.0-next.1) (2026-12-12)

### Features

* **docker:** imagen mínima con targets runtime y migrate, migraciones como Job (ADR 0013) ([39ef4fb](https://github.com/josepanz/konnectere-crm-bff/commit/39ef4fb4b3528bc513cbe3854e579ddeac3de18f))

### Bug Fixes

* **ci:** el job test de GitLab levanta Postgres (extensions.yml) y se alinea con la plantilla ([6f0a872](https://github.com/josepanz/konnectere-crm-bff/commit/6f0a8729fb49a401b0b1cb974c8e020d6b002a42))
* **ci:** plantilla de GitLab con HUSKY=0, alpine/k8s y secret npm en docker build ([c473cbd](https://github.com/josepanz/konnectere-crm-bff/commit/c473cbd8fb50ad8e074c902b05324115d8e78c5b))

## [1.3.0-beta.2](https://github.com/josepanz/konnectere-crm-bff/compare/v1.3.0-beta.1...v1.3.0-beta.2) (2026-12-12)

### Bug Fixes

* **ci:** el job test de GitLab levanta Postgres (extensions.yml) y se alinea con la plantilla ([6f0a872](https://github.com/josepanz/konnectere-crm-bff/commit/6f0a8729fb49a401b0b1cb974c8e020d6b002a42))
* **ci:** plantilla de GitLab con HUSKY=0, alpine/k8s y secret npm en docker build ([c473cbd](https://github.com/josepanz/konnectere-crm-bff/commit/c473cbd8fb50ad8e074c902b05324115d8e78c5b))

## [1.3.0-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.2.0...v1.3.0-beta.1) (2026-12-12)

### Features

* **docker:** imagen mínima con targets runtime y migrate, migraciones como Job (ADR 0013) ([39ef4fb](https://github.com/josepanz/konnectere-crm-bff/commit/39ef4fb4b3528bc513cbe3854e579ddeac3de18f))

## [1.2.0](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.3...v1.2.0) (2026-12-12)

### Features

* **ci:** job security (gitleaks, Trivy, jscpd) y refactors para sonarjs y límites de tamaño ([68c3957](https://github.com/josepanz/konnectere-crm-bff/commit/68c3957f5a2e0f691e5ed9670495311b20408259))

### Bug Fixes

* **security:** runtime sin npm, corepack ni yarn (hallazgos de Trivy image en el tar de npm) ([199ff88](https://github.com/josepanz/konnectere-crm-bff/commit/199ff887942e810062cde6a2c0a655c4ae3aa3dc))

## [1.2.0-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.3...v1.2.0-next.1) (2026-12-12)

### Features

* **ci:** job security (gitleaks, Trivy, jscpd) y refactors para sonarjs y límites de tamaño ([68c3957](https://github.com/josepanz/konnectere-crm-bff/commit/68c3957f5a2e0f691e5ed9670495311b20408259))

### Bug Fixes

* **security:** runtime sin npm, corepack ni yarn (hallazgos de Trivy image en el tar de npm) ([199ff88](https://github.com/josepanz/konnectere-crm-bff/commit/199ff887942e810062cde6a2c0a655c4ae3aa3dc))

## [1.2.0-beta.2](https://github.com/josepanz/konnectere-crm-bff/compare/v1.2.0-beta.1...v1.2.0-beta.2) (2026-12-12)

### Bug Fixes

* **security:** runtime sin npm, corepack ni yarn (hallazgos de Trivy image en el tar de npm) ([199ff88](https://github.com/josepanz/konnectere-crm-bff/commit/199ff887942e810062cde6a2c0a655c4ae3aa3dc))

## [1.2.0-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.3...v1.2.0-beta.1) (2026-12-12)

### Features

* **ci:** job security (gitleaks, Trivy, jscpd) y refactors para sonarjs y límites de tamaño ([68c3957](https://github.com/josepanz/konnectere-crm-bff/commit/68c3957f5a2e0f691e5ed9670495311b20408259))

## [1.1.3](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.2...v1.1.3) (2026-12-12)

### Bug Fixes

* **ci:** el deploy de GitLab fija la versión de la imagen ([36a95be](https://github.com/josepanz/konnectere-crm-bff/commit/36a95be356c9dffd8cd494fd5dec2c992396524f))

## [1.1.3-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.2...v1.1.3-next.1) (2026-12-12)

### Bug Fixes

* **ci:** el deploy de GitLab fija la versión de la imagen ([36a95be](https://github.com/josepanz/konnectere-crm-bff/commit/36a95be356c9dffd8cd494fd5dec2c992396524f))

## [1.1.3-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.2...v1.1.3-beta.1) (2026-12-12)

### Bug Fixes

* **ci:** el deploy de GitLab fija la versión de la imagen ([36a95be](https://github.com/josepanz/konnectere-crm-bff/commit/36a95be356c9dffd8cd494fd5dec2c992396524f))

## [1.1.2](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.1...v1.1.2) (2026-12-12)

### Bug Fixes

* **deploy:** fija la imagen por nombre completo para que el override de versión aplique ([26737d8](https://github.com/josepanz/konnectere-crm-bff/commit/26737d8902008b827f29f6103b19daa1bdb4a062))

## [1.1.2-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.1...v1.1.2-next.1) (2026-12-12)

### Bug Fixes

* **deploy:** fija la imagen por nombre completo para que el override de versión aplique ([26737d8](https://github.com/josepanz/konnectere-crm-bff/commit/26737d8902008b827f29f6103b19daa1bdb4a062))

## [1.1.2-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.1...v1.1.2-beta.1) (2026-12-12)

### Bug Fixes

* **deploy:** fija la imagen por nombre completo para que el override de versión aplique ([26737d8](https://github.com/josepanz/konnectere-crm-bff/commit/26737d8902008b827f29f6103b19daa1bdb4a062))

## [1.1.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.0...v1.1.1) (2026-12-12)

### Bug Fixes

* **ci:** actions a su último major (platform 1.3.3) ([e2e2335](https://github.com/josepanz/konnectere-crm-bff/commit/e2e2335836fec135c6240cd31972c001b9e8ba34))

## [1.1.1-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.0...v1.1.1-next.1) (2026-12-12)

### Bug Fixes

* **ci:** actions a su último major (platform 1.3.3) ([e2e2335](https://github.com/josepanz/konnectere-crm-bff/commit/e2e2335836fec135c6240cd31972c001b9e8ba34))

## [1.1.1-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.1.0...v1.1.1-beta.1) (2026-12-12)

### Bug Fixes

* **ci:** actions a su último major (platform 1.3.3) ([e2e2335](https://github.com/josepanz/konnectere-crm-bff/commit/e2e2335836fec135c6240cd31972c001b9e8ba34))

## [1.1.0](https://github.com/josepanz/konnectere-crm-bff/compare/v1.0.1...v1.1.0) (2026-12-12)

### Features

* X-Service-Version con serviceVersionMiddleware del bff-kit ([2f646d8](https://github.com/josepanz/konnectere-crm-bff/commit/2f646d8f90315813e263eea7bb240d765acc4125))

## [1.1.0-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.0.1...v1.1.0-next.1) (2026-12-12)

### Features

* X-Service-Version con serviceVersionMiddleware del bff-kit ([2f646d8](https://github.com/josepanz/konnectere-crm-bff/commit/2f646d8f90315813e263eea7bb240d765acc4125))

## [1.1.0-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.0.1...v1.1.0-beta.1) (2026-12-12)

### Features

* X-Service-Version con serviceVersionMiddleware del bff-kit ([2f646d8](https://github.com/josepanz/konnectere-crm-bff/commit/2f646d8f90315813e263eea7bb240d765acc4125))

## [1.0.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.0.0...v1.0.1) (2026-12-12)

### Bug Fixes

* **config:** tratar variables de entorno vacías como no definidas ([b1a1fdd](https://github.com/josepanz/konnectere-crm-bff/commit/b1a1fdd754c7383dd6c13d4d00510071a149222e))
* **csv:** no prefijar teléfonos ni números al exportar ([e8a570a](https://github.com/josepanz/konnectere-crm-bff/commit/e8a570ae1c94e12608aa2db16962c88782ea6992))

## [1.0.1-next.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.0.0...v1.0.1-next.1) (2026-12-12)

### Bug Fixes

* **config:** tratar variables de entorno vacías como no definidas ([b1a1fdd](https://github.com/josepanz/konnectere-crm-bff/commit/b1a1fdd754c7383dd6c13d4d00510071a149222e))
* **csv:** no prefijar teléfonos ni números al exportar ([e8a570a](https://github.com/josepanz/konnectere-crm-bff/commit/e8a570ae1c94e12608aa2db16962c88782ea6992))

## [1.0.1-beta.1](https://github.com/josepanz/konnectere-crm-bff/compare/v1.0.0...v1.0.1-beta.1) (2026-12-12)

### Bug Fixes

* **config:** tratar variables de entorno vacías como no definidas ([b1a1fdd](https://github.com/josepanz/konnectere-crm-bff/commit/b1a1fdd754c7383dd6c13d4d00510071a149222e))
* **csv:** no prefijar teléfonos ni números al exportar ([e8a570a](https://github.com/josepanz/konnectere-crm-bff/commit/e8a570ae1c94e12608aa2db16962c88782ea6992))

## 1.0.0 (2026-12-12)

### Features

* configuración, núcleo, integraciones y salud ([0613265](https://github.com/josepanz/konnectere-crm-bff/commit/06132658f53ba8633b6838d442b7a4599943f899))
* **db:** esquema Prisma del dominio CRM y migración inicial ([9fb5f3d](https://github.com/josepanz/konnectere-crm-bff/commit/9fb5f3d245918bf3947114f8c301bc0f277c6f67))
* deals con kanban, pipelines configurables y dashboard ([206428b](https://github.com/josepanz/konnectere-crm-bff/commit/206428bb2fc70e9a7599d3215dc6f855d94f68e6))
* empresas, contactos (import/export CSV), etiquetas y actividades ([5782c8d](https://github.com/josepanz/konnectere-crm-bff/commit/5782c8d162f2e999ca3f77ece06d9372cf769998))
* **seed:** datos demo ficticios ([2d7129c](https://github.com/josepanz/konnectere-crm-bff/commit/2d7129c4a1d77a8d727783e1eeb28c319a385fe8))
