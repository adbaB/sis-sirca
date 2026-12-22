# Plan de Implementación — Cargos Fijos por Tipo de Eventualidad

**Spec de referencia:** `docs/superpowers/specs/2026-12-20-eventuality-fixed-charges-design.md`

---

## Fase 1: Entidad, Enum y Migración de Base de Datos (Backend)
1. Crear `src/eventualities/entities/eventuality-type-fixed-charge.entity.ts` con tabla `eventuality_type_fixed_charges`, `NUMERIC(10,3)` / `NUMERIC(10,2)` con `decimalTransformer`, `FK_etfc_medical_service`, índices `IDX_etfc_type_active_sort` y `IDX_etfc_medical_service_id`, y constraints `CHECK`.
2. Extender `ExtractionSourceType` en `src/eventualities/entities/eventuality-extraction-detail.entity.ts` con `FIXED_CHARGE = 'FIXED_CHARGE'` y actualizar `@Check('CHK_eed_source_type', ...)`.
3. Crear migración `src/database/migrations/1795200000000-CreateEventualityTypeFixedCharges.ts` con `up()` y `down()` reversibles de forma segura.

## Fase 2: Helpers Puros y Transaccionales (TDD)
1. Escribir tests primero en `src/eventualities/helpers/eventuality-fixed-charges.helper.spec.ts` y crear `src/eventualities/helpers/eventuality-fixed-charges.helper.ts` (`calculateFixedChargeLineTotal`, `summarizeFixedChargesCost`, `buildFixedChargeExtractionPayloads`).
2. Escribir tests primero en `src/eventualities/helpers/eventuality-fixed-charges-tx.helper.spec.ts` y crear `src/eventualities/helpers/eventuality-fixed-charges-tx.helper.ts` (`loadActiveFixedChargesInTx`, `applyFixedChargesInTx`).
3. Ejecutar `pnpm test` sobre ambos helpers.

## Fase 3: DTOs, Servicio CRUD, Controlador, Módulo y Catálogo de Auditoría (TDD)
1. Crear DTOs como clases `readonly` con `class-validator`, `class-transformer` y `@ApiProperty`:
   - `src/eventualities/dto/create-fixed-charge.dto.ts`
   - `src/eventualities/dto/update-fixed-charge.dto.ts`
   - `src/eventualities/dto/find-fixed-charges.dto.ts`
2. Escribir tests en `src/eventualities/services/eventuality-fixed-charge.service.spec.ts` y crear `src/eventualities/services/eventuality-fixed-charge.service.ts` (≤ 200 líneas, ≤ 2 dependencias).
3. Escribir tests en `src/eventualities/controllers/eventuality-fixed-charge.controller.spec.ts` y crear `src/eventualities/controllers/eventuality-fixed-charge.controller.ts` (≤ 120 líneas).
4. Registrar entidad, controlador (antes de `EventualitiesController`) y servicio en `src/eventualities/eventualities.module.ts`.
5. Registrar `EventualityFixedChargeController` (`create`, `update`, `remove`) en `src/audit-logs/catalog/eventualities.audit-catalog.ts`.

## Fase 4: Integración en Flujos de Apertura, Aprobación, Edición y OCR
1. `src/eventualities/helpers/eventuality-finalization.helper.ts`: conservar `ExtractionSourceType.FIXED_CHARGE` en `buildUpdatedExtractionPayloads`.
2. `src/eventualities/helpers/eventuality-consumption-merge.helper.spec.ts`: añadir test de regresión verificando preservación de `FIXED_CHARGE` ante OCR `REPLACE`.
3. Integrar `loadActiveFixedChargesInTx` + `applyFixedChargesInTx` en:
   - `src/eventualities/services/eventualities.service.ts` (`createEmergency`, `createAps`, y `updateLockedCoverageWithCap` en `approveEmergency`)
   - `src/eventualities/services/eventuality-hospitalization.service.ts` (`requestHospitalization`)
   - `src/eventualities/services/eventuality-consultation.service.ts` (`scheduleConsultation`)
   - `src/eventualities/services/eventuality-study.service.ts` (`createGeneralEventuality`)
   - `src/eventualities/helpers/eventuality-study-linking.helper.ts` (`createDerivedStudyOrChildEventualityInTx`)
4. Actualizar / ampliar tests unitarios de servicios afectados (`eventualities.service.spec.ts`, `eventuality-hospitalization.service.spec.ts`, `eventuality-consultation.service.spec.ts`, `eventuality-study.service.spec.ts`, `eventuality-finalization.service.spec.ts`).

## Fase 5: Frontend (`sirca-front-app`)
1. Extender tipos en `lib/types.ts` (`ExtractionSourceType`, `EventualityTypeFixedCharge`, `CreateFixedChargePayload`, `UpdateFixedChargePayload`).
2. Crear hook `hooks/useEventualityFixedCharges.ts`.
3. Crear componentes modulares en `components/dashboard/settings/`:
   - `EventualityFixedChargesSettingsCard.tsx`
   - `FixedChargeFormModal.tsx`
4. Integrar `EventualityFixedChargesSettingsCard` en `components/dashboard/settings/SystemSettingsManager.tsx`.
5. Actualizar `components/dashboard/eventualities/EventualityDetailsPage.tsx` para filtro y badge **"Cargo Fijo"** (`FIXED_CHARGE`) preservando el origen al guardar.

## Fase 6: Verificación y Auditoría Final
1. Backend (`sis-sirca`): `pnpm run audit:lines`, `pnpm run check-types`, `pnpm test`, `pnpm run build`.
2. Frontend (`sirca-front-app`): `pnpm exec tsc --noEmit`, `pnpm run lint` / `pnpm run build`.
