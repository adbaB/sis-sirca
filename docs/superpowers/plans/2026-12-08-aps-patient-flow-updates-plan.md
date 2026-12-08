# Plan de Implementación — Actualizaciones del Flujo Clínico APS

- **Fecha:** 2026-12-08
- **Especificación de Diseño:** [`2026-12-08-aps-patient-flow-updates-design.md`](../specs/2026-12-08-aps-patient-flow-updates-design.md)
- **Repositorios / Worktrees (`aps_patient_flow_updates`):**
  - Backend: `sis-sirca`
  - Frontend: `sirca-front-app`

---

## Reglas No Negociables (`AGENTS.md`)

- Archivos nuevos en `sis-sirca/src/`: ≤ 250 líneas recomendadas (límite duro 300). No ampliar clases heredadas (`EventualitiesService`, `EventualityPdfService`).
- Dependencias en constructor: ≤ 4 recomendadas (límite duro 5). Prohibido `@Inject(REQUEST)`.
- `@nestjs/swagger` no está instalado: cero `@ApiProperty`. DTOs como `class` con `readonly`, `@Transform` trim y `class-validator`.
- Cero `any`, cero `console.log`, cero PHI/transcripciones/diagnósticos en logs.
- Transacciones con `@Transactional()` + `resolveQueryRunner`; efectos secundarios (ej. SSE `emitQueueUpdated`) en `registerPostCommitHook`.
- Controladores con rutas estáticas (`EventualityInterconsultationController`, `EventualityClinicalDictationController`) registrados **antes** de `EventualitiesController`.
- Desarrollo guiado por pruebas (TDD Red → Green) en helpers puros y sub-servicios.

---

## Fase 1: Migración de Base de Datos y Entidades TypeORM (`sis-sirca`)
1. Crear migración `src/database/migrations/1794600000000-AddApsFlowFifoAndInterconsultations.ts`:
   - Columnas `queue_sort_at` y `postpone_count` + `CHK_eventualities_postpone_count` + `IDX_eventualities_queue_fifo` en `eventualities`.
   - Tabla `eventuality_interconsultations` con FKs, `CHECK` constraints e índices.
   - Columnas `assigned_doctor_id` e `interconsultation_id` en `eventuality_service_requests`.
   - Columnas `doctor_id` e `interconsultation_id` en `eventuality_treatment_items`.
2. Crear entidad `src/eventualities/entities/eventuality-interconsultation.entity.ts` (`InterconsultationStatus`).
3. Actualizar `eventuality.entity.ts`, `eventuality-service-request.entity.ts` y `eventuality-treatment-item.entity.ts`.
4. Registrar `EventualityInterconsultation` en `EventualitiesModule`.

## Fase 2: Cola FIFO Estricta y Posponer (`sis-sirca`, TDD)
1. Tests y helper puro `src/eventualities/helpers/aps-queue-fifo.helper.ts` + `.spec.ts`.
2. Actualizar `aps-queue-display.helper.ts` + `.spec.ts` para ordenar por `queueSortAt ?? admissionDate ?? createdAt`.
3. Crear `PostponeQueuePatientDto`, actualizar `EventualityQueueService` (`claimPatient` con lock + FIFO, `postponeQueuePatient`), actualizar `EventualityQueueController` (`POST :id/postpone-queue`), actualizar orden de `getDoctorQueue`, y verificar con Vitest.

## Fase 3: Guardias de Récipe, Órdenes Estrictas de Catálogo, Multi-Orden Enfermería y Pendientes Operaciones (`sis-sirca`, TDD)
1. Tests y helper `src/eventualities/helpers/prescription-variant-guard.helper.ts` + `.spec.ts` (solo `MEDICAMENTO`, `NURSING_ORDER` obligatorio de catálogo con bloqueo de nombre/presentación/vía).
2. Sincronización incremental de órdenes de enfermería en `nursing-order-persistence.helper.ts`, `NursingOrdersCommandService` y `.spec.ts`.
3. Helper `interconsultation-sync.helper.ts`, actualización de `ServiceRequestItemDto` (`assignedDoctorId`), `eventuality-clinical-attention.helper.ts`, `eventuality-clinical-persistence.helper.ts` y `EventualityClinicalAttentionService`.
4. Filtro `excludeInternalInterconsultations` y conteo `pendingExternalRequestsCount` en `FindServiceRequestsDto`, `eventuality-pending-requests.helper.ts` y `EventualitiesService`.

## Fase 4: Interconsultas Multi-Informe, PDF y Dictado Clínico IA (`sis-sirca`, TDD)
1. Helper `interconsultation.helper.ts` + `.spec.ts`, DTOs `QueryDoctorInterconsultationsDto` y `SaveInterconsultationDto`.
2. Servicio `EventualityInterconsultationService` + `.spec.ts` y controlador `EventualityInterconsultationController`.
3. Actualización de `consultation-ownership.helper.ts` para acceso de médicos interconsultantes.
4. Helper `interconsultation-pdf-data.helper.ts`, plantilla `medical-report.hbs`, `EventualityPdfService` y `EventualityPdfController` (`?interconsultationId`).
5. Dictado IA: `StructureClinicalDictationDto`, `clinical-dictation.helper.ts` + `.spec.ts`, `ClinicalDictationService` + `.spec.ts`, `EventualityClinicalDictationController`.
6. Cablear módulo `EventualitiesModule` y correr `audit:lines`, `check-types`, `test` y `build`.

## Fase 5: Tipos, Hooks y Panel Médico (`sirca-front-app`)
1. Actualizar `lib/types.ts` y `hooks/useEventualities.ts`.
2. Crear `hooks/useApsInterconsultations.ts` y `hooks/useSpeechDictation.ts`.
3. Crear `DoctorInterconsultationsTab.tsx` y actualizar `DoctorDashboardManager.tsx` (fix `claimPatient`, orden FIFO, botón «No se presentó», pestaña «Interconsultas»).

## Fase 6: Estación Clínica APS (`sirca-front-app`)
1. Añadir `hideStock` a `InventoryVariantPicker.tsx`.
2. Rediseñar `ApsPrescriptionTab.tsx` (flujo uno-por-uno con «Guardar Medicamento» + auto-borrador, solo `MEDICAMENTO`, sin stock, bloqueo en «Enfermería SIRCA»).
3. Crear `ApsVoiceDictationBar.tsx`, añadir micrófono a `MarkdownMedicalEditor.tsx` / `MarkdownEditorToolbar.tsx` y `ApsEvaluationTab.tsx`.
4. Actualizar `ApsServiceOrdersTab.tsx` (sin texto libre, sin badges de cobertura, selector médico + razón en interconsulta).
5. Crear `InterconsultationContextBanner.tsx` y actualizar `useApsConsultationForm.ts`, `ApsConsultationWorkspace.tsx` y `EventualityDetailsPage.tsx`.

## Fase 7: Visibilidad de Solicitudes Pendientes en Operaciones (`sirca-front-app`)
1. Añadir `eventualityId` y `excludeInternalInterconsultations` a `PendingServiceRequestsSection.tsx`.
2. Crear `ApsPendingRequestsPanel.tsx` e integrarlo en `ApsOperationsManager.tsx` con badges clicables por fila y pestaña dedicada.

## Fase 8: Auditoría y Verificación Integral
- Backend: `pnpm run audit:lines`, `pnpm run check-types`, `pnpm run check-lint`, `pnpm test`, `pnpm run build`.
- Frontend: `npx tsc --noEmit`, `pnpm run lint`, `pnpm run build`.
