# Visibilidad del límite de uso superado (Frecuencia de Servicios) — Diseño

## 1. Objetivo
Que el front pueda mostrar cuando un afiliado superó el límite de uso (`MONTHLY`/`ANNUAL`) de un servicio del plan:
1. **Pantalla de beneficios**: por servicio, usados, restantes y `isLimitExceeded`.
2. **Creación de eventualidad**: error estructurado (código + detalles) para avisar y ofrecer el override administrativo.

Lenguaje ubicuo (GLOSSARY): afiliado = `ContractPerson`, plan-servicio = `PlanService`, período de cobertura = `ContractCoveragePeriod`.

## 2. Arquitectura
```mermaid
flowchart LR
  PB[PersonBenefitsService] --> SU[ServiceUsageCounterService]
  SF[ServiceFrequencyService] --> SU
  SU --> H[service-frequency-limit.helper]
  SF -->|excedido| EX[InvalidDomainOperationException + SERVICE_FREQUENCY_LIMIT_EXCEEDED + details]
  PB -->|usedCount, remainingCount, isLimitExceeded| FE[Front]
  EX --> FE
```

## 3. Componentes
- **`ServiceUsageCounterService`** (nuevo, `eventualities/services/`): extrae de `ServiceFrequencyService` la lógica `countServiceUsage` y expone `countUsageByServices(em, contractPersonId, coveragePeriodId, planServices): Map<medicalServiceId, number>` (una sola consulta agrupada, evita N+1 en beneficios). `ServiceFrequencyService` pasa a delegarle el conteo.
- **Helper puro** (`service-frequency-limit.helper.ts`): nueva `buildServiceUsageSummary({ limitType, limitQuantity, usedCount }) → { usedCount, remainingCount: number | null, isLimitExceeded }`. `isLimitExceeded = usedCount >= limitQuantity` (misma regla que `evaluateServiceFrequencyLimit`). Con `UNLIMITED`/null: `remainingCount = null`, `isLimitExceeded = false`.
- **`PersonBenefitsService`**: inyecta `ServiceUsageCounterService` y `CoveragePeriodService` (resuelve período activo; total ≤ 5 dependencias, hoy 4 → 6 con ambos; ver nota) y agrega los campos al item.
- **DTO `PersonBenefitItemDto`**: `readonly usedCount: number`, `readonly remainingCount: number | null`, `readonly isLimitExceeded: boolean` (con `@ApiProperty`). `status` no cambia.
- **Error**: nuevo `ErrorCode.SERVICE_FREQUENCY_LIMIT_EXCEEDED`. En `handleLimitExceeded`, se lanza `InvalidDomainOperationException(reason, ErrorCode.SERVICE_FREQUENCY_LIMIT_EXCEEDED, { medicalServiceId, usedCount, limitQuantity, limitType })`. Mismo HTTP 4xx actual; el mensaje no cambia. `evaluateServiceFrequencyLimit` ya devuelve `usedCount`/`limitQuantity`; se agrega `limitType` y `medicalServiceId`.
- **Front (`sirca-front-app`)**: en beneficios, badge "Límite superado (usados/límite)" y contador por servicio; en el formulario de eventualidad, detectar `errorCode === SERVICE_FREQUENCY_LIMIT_EXCEEDED` y mostrar aviso con la opción de override (si tiene permiso).

> Nota de dependencias: para no pasar de 5 inyecciones en `PersonBenefitsService`, se inyecta solo `ServiceUsageCounterService`, que resuelve internamente el período activo (vía `CoveragePeriodService.getOrCreateActivePeriod` o consulta de solo lectura sin crear).
> Decisión: usar consulta de solo lectura del período activo (no crear períodos al consultar beneficios).

## 4. Manejo de errores
- Sin período activo: conteo `ANNUAL` = 0 (sin error); `MONTHLY` no depende del período.
- Cero PHI en logs: solo IDs internos.
- El override existente (`overrideFrequencyLimit` + permiso + razón) no cambia.

## 5. Pruebas (TDD, Vitest)
- Helper puro `buildServiceUsageSummary`: ilimitado, bajo límite, igual al límite, sobre el límite.
- `ServiceUsageCounterService`: conteo agrupado, excluye CANCELLED/REJECTED y extracciones REMOVED.
- `ServiceFrequencyService`: el error incluye código y `details`.
- `PersonBenefitsService`: items incluyen `usedCount/remainingCount/isLimitExceeded`; `status` intacto.
- Front: render del badge y del aviso por código de error.

## 6. Fuera de alcance
Cambiar la regla de conteo (p. ej. `createdAt` vs fecha de atención), reglas de fairness de WhatsApp y saldo monetario de cobertura.
