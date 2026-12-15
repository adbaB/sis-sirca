# Plan: Límite de uso superado visible en front

Spec: `docs/superpowers/specs/2026-12-15-service-frequency-limit-exceeded-design.md`

## Fase 1 — Backend: error estructurado (aditivo)
1. Red/Green: helper puro `buildServiceUsageSummary` + test.
2. `ErrorCode.SERVICE_FREQUENCY_LIMIT_EXCEEDED`; `evaluateServiceFrequencyLimit` devuelve `limitType`; `handleLimitExceeded` lanza con código y `details`. Test en `service-frequency.service`.

## Fase 2 — Backend: beneficios
3. Extraer `ServiceUsageCounterService` (conteo agrupado + período activo solo lectura); `ServiceFrequencyService` delega. Registrar en `EventualitiesModule`/exportar.
4. `PersonBenefitItemDto` + `PersonBenefitsService` con `usedCount`, `remainingCount`, `isLimitExceeded`. Tests.

## Fase 3 — Front (`sirca-front-app`)
5. Tipos en `lib/types.ts`; badge/contador en la UI de beneficios (`usePersonBenefits`); aviso por código de error en el formulario de eventualidad.

## Fase 4 — Auditoría
`npm run audit:lines`, `check-types`, `test`, `build`.

Cambios aditivos: el contrato existente no se rompe.
