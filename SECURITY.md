# Política de seguridad

## Versiones soportadas

Se corrigen vulnerabilidades en la última versión estable (`master`) y en la rama `qa` vigente.

## Reportar una vulnerabilidad

No abras issues públicos con detalles de la vulnerabilidad. Usá **GitHub Security Advisories** del repositorio
(pestaña _Security_ > _Report a vulnerability_) o un issue privado dirigido al responsable.

Incluí: descripción, pasos de reproducción, impacto estimado y versión afectada.
Respondemos en un plazo objetivo de 5 días hábiles y coordinamos la divulgación una vez publicado el fix.

## Buenas prácticas del proyecto

- Sin secretos en el repositorio; se cargan como secrets de CI o variables de entorno.
- Dependencias actualizadas y auditadas (`pnpm audit`).
- Los tokens de sesión nunca llegan al navegador (patrón BFF + cookie httpOnly).

## Dependencias

CI ejecuta `pnpm audit --audit-level=high --prod=false` y falla ante cualquier advisory alto o crítico con fix disponible.
`effect` (transitiva de Prisma) se fuerza a `>=3.22.1 <4` por GHSA-7589-6fvf-x4pw (`overrides` en `pnpm-workspace.yaml`).
