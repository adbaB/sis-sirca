# Plan de Implementación — Ajustes de Servicios (`service_type`), Elegibilidad Estricta, APS sin Bloqueo y Flujo Unificado de Cita + Múltiples Estudios

- **Fecha:** 2026-12-02
- **Spec de Referencia:** [2026-12-02-servicios-aps-citas-estudios-design.md](file:///c:/Users/User/Proyectos/sirca/sis-sirca/docs/superpowers/specs/2026-12-02-servicios-aps-citas-estudios-design.md)
- **Repositorios:**
  - Backend: `c:\Users\User\Proyectos\sirca\sis-sirca`
  - Frontend: `c:\Users\User\Proyectos\sirca\sirca-front-app`

---

## Mapa de Slices Paralelos (Hydrogen — Propiedad Exclusiva Disjunta)

Los 3 slices de implementación tienen **cero intersección de archivos** y pueden ejecutarse en paralelo porque los contratos DTO/HTTP están completamente cerrados en la especificación de diseño:

| Slice / Agente | Repositorio | Propiedad Exclusiva de Archivos | Dependencias Cruzadas |
| :--- | :--- | :--- | :--- |
| **`be-plans-persons`** | `sis-sirca` | `src/plans/**`, `src/persons/**`, `src/database/migrations/1794400000000-AddServiceTypeToMedicalServices.ts` | Ninguna (autocontenido) |
| **`be-eventualities-booking`** | `sis-sirca` | `src/eventualities/**` | Ninguna (usa `MedicalService`, `PlanService`, `ContractPerson` y `evaluateServiceEligibility` ya existentes; no importa `MedicalServiceType`) |
| **`fe-servicios-booking`** | `sirca-front-app` | `lib/types.ts`, `hooks/useMedicalServices.ts`, `components/dashboard/medical-services/**`, `components/dashboard/plans/coverage/**`, `components/dashboard/verification/**`, `components/dashboard/medical/aps-workspace/ApsServiceOrdersTab.tsx`, `components/dashboard/eventualities/EventualityDetailsPage.tsx`, `components/dashboard/eventualities/EventualityDetailModal.tsx` | Consume los contratos exactos de `be-plans-persons` y `be-eventualities-booking` |
| **Gate QA Final** | Ambos | Solo lectura + suite completa (`audit:lines`, `check-types`, `test`, `build`, `tsc --noEmit`, `eslint`) | Se ejecuta al completar los 3 slices |

> **Regla transversal `sis-sirca`:** `@nestjs/swagger` **NO** está instalado en `package.json`. Prohibido importar `@ApiProperty` o `@ApiPropertyOptional`. Usar JSDoc + `class-validator` / `class-transformer`, cero `any`, cero `...dto`, `ParseUUIDPipe` en parámetros `:id` UUID, `@Transactional()`, cero PHI en logs.

---

## Slice 1 — `be-plans-persons` (Backend: `service_type`, Migración y Búsqueda en `plans` + `persons`)

**Propiedad exclusiva:** `sis-sirca/src/plans/**`, `sis-sirca/src/persons/**`, `sis-sirca/src/database/migrations/1794400000000-AddServiceTypeToMedicalServices.ts`.

### Paso 1.1 — Enum, Migración y Entidad `MedicalService`
1. **Crear** `src/plans/enums/medical-service-type.enum.ts`:
   - Exportar `enum MedicalServiceType` con valores `CONSULTA`, `LABORATORIO`, `IMAGEN`, `ESTUDIO_ESPECIAL`, `PROCEDIMIENTO`, `OTRO`.
2. **Crear** `src/database/migrations/1794400000000-AddServiceTypeToMedicalServices.ts`:
   - Clase `AddServiceTypeToMedicalServices1794400000000`.
   - `up`: agregar columna `"service_type" VARCHAR(30) NOT NULL DEFAULT 'OTRO'`, constraint `"CHK_medical_services_service_type"`, índice `"IDX_medical_services_service_type"`, y `UPDATE` idempotente de backfill inteligente usando `service_categories` (`name`, `code`) y `medical_services` (`name`, `code`) solo donde `"service_type" = 'OTRO'`.
   - `down`: `DROP INDEX IF EXISTS`, `DROP CONSTRAINT IF EXISTS`, `DROP COLUMN IF EXISTS`.
3. **Modificar** `src/plans/entities/medical-service.entity.ts` y `src/plans/entities/medical-service.entity.spec.ts`:
   - Añadir `@Index('IDX_medical_services_service_type', ['serviceType'])`, `@Check('CHK_medical_services_service_type', ...)` y columna `serviceType: MedicalServiceType` (`name: 'service_type'`, `default: MedicalServiceType.OTRO`).
   - Añadir test en `medical-service.entity.spec.ts` validando `serviceType`.

### Paso 1.2 — Helpers Puros y DTOs de Búsqueda (TDD Red → Green)
4. **Crear** `src/plans/helpers/plan-service-filter.helper.spec.ts` y luego `src/plans/helpers/plan-service-filter.helper.ts` (≤ 90L):
   - Tests: filtrar por `search` (nombre o código, case-insensitive), por `serviceType`, por `categoryId`, combinado, y agrupación `grouped: true` en `GroupedCategoryServices[]`.
5. **Crear** `src/persons/helpers/person-benefits-filter.helper.spec.ts` y luego `src/persons/helpers/person-benefits-filter.helper.ts` (≤ 70L):
   - Tests: filtrar `PersonBenefitItemDto[]` por `search`, `serviceType`, `categoryId` manteniendo el orden original.
6. **Crear / Modificar DTOs** (clases `readonly`, `@Transform` trim + normalización de cadenas vacías a `undefined` en todos los query params string/enum/UUID opcionales para evitar HTTP 400 bajo `ValidationPipe`, **CERO `@ApiProperty`**):
   - **Crear** `src/plans/dto/query-medical-services.dto.ts` (≤ 55L): `search?`, `serviceType?`, `categoryId?`, `isActive?`.
   - **Modificar** `src/plans/dto/create-medical-service.dto.ts`: agregar `@IsOptional() @IsEnum(MedicalServiceType) readonly serviceType?: MedicalServiceType;` y `@Transform` trim en cadenas.
   - **Modificar** `src/plans/dto/query-plan-services.dto.ts`: agregar `search?`, `serviceType?`, `categoryId?` (normalizando vacíos a `undefined`) junto a `grouped?`.
   - **Crear** `src/persons/dto/query-person-benefits.dto.ts` (≤ 55L): `contractPersonId?`, `search?`, `serviceType?`, `categoryId?` (normalizando vacíos a `undefined`).
   - **Modificar** `src/persons/dto/person-benefits-response.dto.ts`: agregar `serviceType: MedicalServiceType;` a `PersonBenefitItemDto`.

### Paso 1.3 — Servicios y Controladores `plans` y `persons`
7. **Modificar** `src/plans/services/medical-services.service.ts` (≤ 180L, 3 deps) + `medical-services.service.spec.ts`:
   - En `create()` asignar `serviceType: createMedicalServiceDto.serviceType ?? MedicalServiceType.OTRO` explícitamente (evitar `...dto` en propiedades nuevas).
   - En `findAll(query?: QueryMedicalServicesDto)`: sin filtros mantiene `repository.find(...)`; con filtros usa `createQueryBuilder('ms').leftJoinAndSelect('ms.category', 'category')` aplicando `search` (`ILIKE` en `name`/`code`), `serviceType`, `categoryId` e `isActive`.
   - En `update()`: asignar explícitamente los campos actualizados incluyendo `serviceType`.
   - Actualizar mocks de `MedicalService` en `medical-services.service.spec.ts` y añadir tests de filtrado.
8. **Modificar** `src/plans/controllers/medical-services.controller.ts` (≤ 55L) + `medical-services.controller.spec.ts`:
   - `findAll(@Query() query: QueryMedicalServicesDto)` y `ParseUUIDPipe` en `:id` (`findOne`, `update`, `remove`).
9. **Modificar** `src/plans/services/plan-services.service.ts` (reducir de 404L → **≤ 380L**, 5 deps) + `src/plans/controllers/plans.controller.ts` (≤ 120L) + `plan-services.service.spec.ts` + `plans.controller.spec.ts`:
   - `findByPlan(planId, grouped = false, filters?)` delega filtrado y agrupación a `filterAndGroupPlanServices(...)`.
   - `PlansController.findServices` pasa `{ search, serviceType, categoryId }` cuando exista algún filtro (y llama `findByPlan(id, query.grouped)` cuando no haya filtros) y aplica `ParseUUIDPipe` en `:id`.
10. **Modificar** `src/persons/services/person-benefits.service.ts` (≤ 235L, 4 deps) + `src/persons/controllers/persons.controller.ts` (≤ 90L) + `person-benefits.service.spec.ts` + `persons.controller.spec.ts`:
    - Incluir `serviceType: medicalService?.serviceType ?? MedicalServiceType.OTRO` en cada ítem mapeado.
    - Aceptar `contractPersonIdOrQuery?: string | QueryPersonBenefitsDto`, aplicar `filterPersonBenefitItems(services, filters)` y conectar `@Query() query: QueryPersonBenefitsDto` en `PersonsController.getPersonBenefits`.

### Verificación Slice 1
```powershell
npx prettier --write "src/plans/**/*.ts" "src/persons/**/*.ts" "src/database/migrations/1794400000000-AddServiceTypeToMedicalServices.ts"
pnpm exec eslint "src/plans/**/*.ts" "src/persons/**/*.ts" "src/database/migrations/1794400000000-AddServiceTypeToMedicalServices.ts"
npx vitest run src/plans src/persons
npm run check-types
```

---

## Slice 2 — `be-eventualities-booking` (Backend: APS, Bloqueo Estricto Estudios y Flujo Unificado `Booking`)

**Propiedad exclusiva:** `sis-sirca/src/eventualities/**`.

### Paso 2.1 — Helpers Puros y de Persistencia (TDD Red → Green)
1. **Crear** `src/eventualities/helpers/aps-default-service.helper.spec.ts` y luego `src/eventualities/helpers/aps-default-service.helper.ts` (≤ 75L):
   - Tests para `tryAssignApsDefaultServiceOnClose(em, eventuality, doctor)`:
     - Asigna `doctor.defaultMedicalServiceId` cuando `eventuality.type === APS`, `eventuality.medicalServiceId == null`, y `evaluateServiceEligibility` retorna `'COVERED'`.
     - NO asigna (y NO lanza excepción) si `status` es `'NOT_IN_PLAN'`, `'EXCLUDED'` o `'WAITING_PERIOD'`.
     - NO sobrescribe si `eventuality.medicalServiceId` ya existe.
     - NO falla si `doctor` o `contractPerson` o `plan` no existen.
2. **Crear** `src/eventualities/helpers/study-plan-guard.helper.spec.ts` y luego `src/eventualities/helpers/study-plan-guard.helper.ts` (≤ 65L):
   - Tests para `assertStudyExtractionServicesEligible(em, eventuality, items, prevById)`:
     - En `EventualityType.STUDY`, rechaza con `InvalidDomainOperationException` cuando un ítem nuevo/modificado (no `REMOVED`) tiene `medicalServiceId` fuera de plan, excluido o en carencia.
     - Ignora ítems sin `medicalServiceId`, ítems `REMOVED`, ítems cuyo `medicalServiceId` no cambió respecto a `prevById`, y eventualidades `EMERGENCY` / `HOSPITALIZATION`.
3. **Modificar** `src/eventualities/helpers/eventuality-study.helper.ts` (≤ 135L) y crear/ampliar `src/eventualities/helpers/eventuality-study.helper.spec.ts`:
   - Actualizar `buildStudyPreloadSpecs(requests, srvById, validatedServices, appliedFactor)` para precargar cada orden pendiente y además cualquier `validatedService` seleccionado explícitamente en `medicalServiceIds[]` que no haya sido cubierto por una orden (evitando duplicados y asegurando que todos los estudios queden en `EventualityExtractionDetail`).

### Paso 2.2 — APS Admisión Libre + Cierre No-Bloqueante
4. **Modificar** `src/eventualities/services/eventualities.service.ts` + `eventualities.service.spec.ts`:
   - En `createAps` (línea 1324): cambiar `const srvId = dto.medicalServiceId || doctor?.defaultMedicalServiceId || null;` por `const srvId = dto.medicalServiceId ?? null;`.
   - Agregar test verificando que `createAps` sin `dto.medicalServiceId` NO falla ni bloquea aunque `doctor.defaultMedicalServiceId` esté fuera de plan o excluido, dejando `medicalServiceId: null`.
5. **Modificar** `src/eventualities/helpers/eventuality-clinical-persistence.helper.ts` (≤ 195L) y verificar `src/eventualities/services/eventuality-clinical-attention.service.ts` (**4 deps, ≤ 250L**) + `eventuality-clinical-attention.service.spec.ts`:
   - En `applyConsultationOutcomeInTx`: cuando `dto.completeConsultation === true`, ejecutar `await tryAssignApsDefaultServiceOnClose(em, eventuality, doctor)` antes de `save(eventuality)`.
   - Confirmar que `syncPendingServiceRequests` permanece libre de validación de plan (autonomía clínica intacta).
   - Añadir tests en `eventuality-clinical-attention.service.spec.ts` para cierre APS con `defaultMedicalServiceId` cubierto vs fuera de plan (sin bloqueo).

### Paso 2.3 — Estudios Múltiples, Hoja de Consumo `STUDY` y Orquestación Unificada `@Transactional()`
6. **Crear `src/eventualities/dto/consultation-lifecycle.dto.ts` (≤ 50L) y modificar `src/eventualities/dto/schedule-consultation.dto.ts` (≤ 125L, **CERO `@ApiProperty`**):**
   - Extraer `RescheduleConsultationDto`, `CancelConsultationDto` y `FindDoctorConsultationsCalendarDto` hacia `consultation-lifecycle.dto.ts` (re-exportadas desde `schedule-consultation.dto.ts` para conservar imports existentes) y así cumplir el límite duro ≤ 150L.
   - Agregar en `ScheduleConsultationDto`: `studyMedicalServiceIds?: string[]`, `studyServiceRequestIds?: string[]`, `studyClinicName?: string`, `studyNotes?: string` con validadores `IsUUID('4', { each: true })` y `@Transform` trim.
7. **Modificar** `src/eventualities/helpers/eventuality-study-persistence.helper.ts` (**≤ 245L**) y `src/eventualities/services/eventuality-study.service.ts` (reducir de 260L → **≤ 235L**, 5 deps) + `eventuality-study.service.spec.ts`:
   - En `collectGeneralServiceIds`: deshabilitar explícitamente el fallback a `doctor?.defaultMedicalServiceId` cuando `dto.type === EventualityType.STUDY || dto.type === EventualityType.APS` (conservarlo solo en `CONSULTATION`).
   - `createGeneralEventuality`: exigir `rawSrvIds.length > 0` cuando `dto.type === EventualityType.STUDY`.
   - `createFromRequests`: exigir `allSrvIds.length > 0` cuando `dto.type === EventualityType.STUDY` y pasar `validatedServices` a `buildStudyPreloadSpecs`.
   - Agregar método `createStudyLinkedToConsultation(...)`: si `params.serviceRequestIds?.length`, deduplicar IDs (`uniqueReqIds`), cargar con `relations: { medicalService: true }`, verificar `requests.length === uniqueReqIds.length` (`EntityNotFoundException`), validar `req.personId === params.personId && req.contractPersonId === params.contractPersonId` (`InvalidDomainOperationException`) y luego ejecutar `validatePendingRequestsGroup(requests, EventualityType.STUDY)`; validar cobertura/frecuencia, bloquear saldo, crear `STUDY` hija (`parentEventualityId = consultation.id`), precargar `EventualityExtractionDetail[]` y marcar `studyServiceRequestIds` como `CONVERTED`.
8. **Modificar** `src/eventualities/services/eventuality-finalization.service.ts` (≤ 265L, 4 deps) + `eventuality-finalization.service.spec.ts`:
   - En `updateExtractionDetails`, llamar `await assertStudyExtractionServicesEligible(em, eventuality, editableDtoItems, prevById)` antes de construir payloads.
9. **Crear** `src/eventualities/services/eventuality-booking.service.spec.ts` y luego `src/eventualities/services/eventuality-booking.service.ts` (≤ 120L, **3 deps**: `dataSource`, `consultationService`, `studyService`):
   - Método `@Transactional() scheduleConsultationWithOptionalStudies(dto: ScheduleConsultationDto): Promise<Eventuality>`:
     - Crea `consultation` vía `consultationService.scheduleConsultation(dto)`.
     - Si `dto.studyMedicalServiceIds?.length` o `dto.studyServiceRequestIds?.length`, invoca `studyService.createStudyLinkedToConsultation(...)` dentro de la misma transacción `@Transactional()` y adjunta `consultation.childEventualities = [childStudy]`.
   - Tests:
     - Solo cita (sin `studyMedicalServiceIds` ni `studyServiceRequestIds`) → retorna solo la consulta sin llamar a `studyService`.
     - Cita + múltiples estudios → crea `CONSULTATION` + `STUDY` hija con `parentEventualityId`, propaga `childEventualities`.
     - Si `studyService` falla (p. ej. estudio fuera de plan / saldo insuficiente), la transacción completa revierte la consulta.
10. **Modificar** `src/eventualities/controllers/eventuality-consultation.controller.ts` (≤ 80L, **2 deps**: `bookingService`, `lifecycleService`) + `eventuality-consultation.controller.spec.ts` y `src/eventualities/eventualities.module.ts`:
    - Reemplazar `consultationService` por `bookingService` (`EventualityBookingService`) en `EventualityConsultationController` (evita parámetro sin uso en ESLint) y delegar `POST /eventualities/consultations` en `bookingService.scheduleConsultationWithOptionalStudies(dto)`.
    - Actualizar `eventuality-consultation.controller.spec.ts` mockeando `EventualityBookingService`.
    - Registrar y exportar `EventualityBookingService` en `EventualitiesModule`.
    - Mantener `EventualityConsultationService` sin cambios de constructor (conserva **5** deps y 213L).

### Verificación Slice 2
```powershell
npx prettier --write "src/eventualities/**/*.ts"
pnpm exec eslint "src/eventualities/**/*.ts"
npx vitest run src/eventualities
npm run check-types
npm run audit:lines
```
*(Verificar en `audit:lines` que `eventuality-study.service.ts` bajó a ≤ 235L, `eventuality-clinical-attention.service.ts` ≤ 255L y 0 archivos nuevos superan 250L.)*

---

## Slice 3 — `fe-servicios-booking` (Frontend: Filtros, Elegibilidad Estricta, APS Libre y Flujo Unificado)

**Propiedad exclusiva:** `sirca-front-app/**`.

### Paso 3.1 — Tipos, Hooks y Catálogo / Planes
1. **Modificar** `lib/types.ts`:
   - Agregar `MedicalServiceType`, `MEDICAL_SERVICE_TYPE_LABELS`, `MEDICAL_SERVICE_TYPE_OPTIONS`.
   - Agregar `serviceType?` en `MedicalService`, `CreateMedicalServiceDto`, `UpdateMedicalServiceDto`, `PersonBenefitItem`.
   - Agregar `medicalServiceIds?: string[]` en `CreateGeneralEventualityPayload`.
   - Agregar `studyMedicalServiceIds?: string[]`, `studyServiceRequestIds?: string[]`, `studyClinicName?: string`, `studyNotes?: string` en `ScheduleConsultationPayload`.
   - Agregar `contractPersonId?: string` en `EventualityServiceRequest['eventuality']`.
2. **Modificar** `hooks/useMedicalServices.ts`:
   - Soportar filtros opcionales (`search`, `serviceType`, `categoryId`, `isActive`) en `fetchServices`, omitiendo cualquier parámetro vacío, `undefined` o `'ALL'` al construir `URLSearchParams`.
3. **Modificar** `components/dashboard/medical-services/MedicalServicesList.tsx` y `MedicalServiceFormModal.tsx`:
   - Añadir filtro dropdown `serviceType`, badge visual en filas y campo `<Select>` `Tipo de Servicio` en el formulario de creación/edición.
4. **Modificar** `components/dashboard/plans/coverage/PlanCoverageManager.tsx`, `BatchAddServicesModal.tsx` y `PlanServiceFormModal.tsx`:
   - Añadir filtro por `serviceType` y `categoryId` en `PlanCoverageManager` y `BatchAddServicesModal`.
   - Reemplazar el `<Select>` plano de `PlanServiceFormModal` por buscador por nombre/código + filtro por `serviceType` + filtro por categoría.

### Paso 3.2 — `BeneficiaryServiceSelector.tsx` (Búsqueda + Multi-Selección + Bloqueo Estricto)
5. **Modificar** `components/dashboard/verification/BeneficiaryServiceSelector.tsx`:
   - Añadir barra de búsqueda por nombre/código + filtros por `serviceType` y `categoryId`.
   - Hacer opcionales `selectedServiceId?` y `onSelectService?` y añadir soporte `mode?: 'single' | 'multiple'` (`selectedServiceIds`, `onSelectServiceIds`, `defaultServiceTypeFilter`).
   - Cerrar hueco de plan con 0 servicios: cuando `required === true` y (`services.length === 0` o `counts.covered === 0` o `loading`), emitir `isBlocked: true` (`blockReason: 'NO_PLAN_SERVICES' | 'LOADING'`) con banner rojo explícito.
   - Deshabilitar (`disabled`) opciones/ítems con estado `EXCLUDED` o `WAITING_PERIOD` para impedir seleccionarlos.
   - Mantener compatibilidad total de props con `ConsultationAssignmentPanel.tsx`.

### Paso 3.3 — `OperativeActionModal.tsx` y `PendingServiceRequestsSection.tsx`
6. **Crear** `components/dashboard/verification/UnifiedConsultationStudyFields.tsx` y **modificar** `components/dashboard/verification/OperativeActionModal.tsx`:
   - **Tab `APS`:** eliminar `BeneficiaryServiceSelector` y no enviar `medicalServiceId` en `createAps`.
   - **Tab unificada `Cita y Estudios`:**
     - Mapear `initialAction === 'APPOINTMENT'` → sub-modo `'APPOINTMENT_ONLY'` y `initialAction === 'LETTER'` → sub-modo `'STUDY_ONLY'`, con selector segmentado entre **`Solo Cita`**, **`Solo Estudios`** y **`Cita + Estudios`**.
     - `Solo Cita`: calendario + fairness + `BeneficiaryServiceSelector` (single, `defaultServiceTypeFilter="CONSULTA"`).
     - `Solo Estudios`: `BeneficiaryServiceSelector` (`mode="multiple"`) → `createGeneralEventuality({ type: 'STUDY', medicalServiceIds, medicalServiceId: medicalServiceIds[0], ... })`.
     - `Cita + Estudios`: calendario + fairness + servicio de consulta + `BeneficiaryServiceSelector` (`mode="multiple"`, estudios) + proveedor/laboratorio de estudios → `scheduleConsultation({ ..., studyMedicalServiceIds, studyClinicName })`.
     - Pantalla de éxito muestra tanto la consulta como la eventualidad hija de estudios (`createdEventuality.childEventualities?.[0]`) con sus PDFs y enlaces.
7. **Modificar** `components/dashboard/verification/PendingServiceRequestsSection.tsx`:
   - Permitir seleccionar solicitudes `CONSULTATION` + `STUDY` (`LABORATORY`, `IMAGING`, `SPECIAL_STUDY`) en conjunto; mostrar alerta solo si se mezcla `HOSPITALIZATION`.
   - Soportar derivación `STUDY_ONLY` (multi-estudio `medicalServiceIds[]` en `createFromRequests`), `APPOINTMENT_ONLY` y `BOTH` (`scheduleConsultation` con `serviceRequestIds` de consulta + `studyServiceRequestIds` + `studyMedicalServiceIds`, mapeando explícitamente `medicalServiceId: selectedConsultationServiceId || undefined`, `clinicName: clinicName.trim() || undefined`, `studyClinicName: studyClinicName.trim() || undefined`, `isMedicalFollowUp`, `overrideFairness` y `fairnessOverrideReason` solo si `overrideFairness === true`, sin spread de `...fairnessOverride`).
   - Corregir resolución de `contractPersonId` tomando `firstReq?.contractPersonId || firstReq?.eventuality?.contractPersonId`.
   - Mostrar confirmación dual cuando se crean consulta + estudio hijo en la misma transacción.

### Paso 3.4 — Autonomía Clínica APS vs. Hoja de Consumo `STUDY`
8. **Modificar** `components/dashboard/medical/aps-workspace/ApsServiceOrdersTab.tsx`:
   - Conservar texto libre, chips de 1 clic y badges no bloqueantes; agregar selector/pills de `serviceType` en el dropdown de búsqueda del catálogo SIRCA.
9. **Modificar** `components/dashboard/eventualities/EventualityDetailsPage.tsx` y `EventualityDetailModal.tsx`:
   - En la sección "Agregar Servicio del Catálogo SIRCA" (hoja de consumo), integrar `usePersonBenefits(currentEv?.personId, currentEv?.contractPersonId)`, buscador por nombre/código y filtro por `serviceType`.
   - Para `currentEv?.type === 'STUDY'`, filtrar exclusivamente servicios del plan y deshabilitar ítems `EXCLUDED` / `WAITING_PERIOD`.

### Verificación Slice 3
```powershell
pnpm exec tsc --noEmit
pnpm exec eslint lib/types.ts hooks/useMedicalServices.ts components/dashboard/medical-services components/dashboard/plans/coverage components/dashboard/verification components/dashboard/medical/aps-workspace/ApsServiceOrdersTab.tsx components/dashboard/eventualities/EventualityDetailsPage.tsx components/dashboard/eventualities/EventualityDetailModal.tsx
```

---

## Gate Final QA (Cross-Repo Verification — Solo Lectura)

Una vez completados los 3 slices, ejecutar el gate integral de calidad:

1. **Backend (`sis-sirca`):**
   - `npm run check-types` (0 errores)
   - `npm run audit:lines` (0 archivos nuevos/modificados por encima de límites; mejora neta en `plan-services.service.ts` y `eventuality-study.service.ts`)
   - `npm run test` (toda la suite Vitest en verde)
   - `npm run build` (compilación limpia)
   - `npx prettier --check .` y `pnpm exec eslint .`
2. **Frontend (`sirca-front-app`):**
   - `pnpm exec tsc --noEmit` (0 errores)
   - `pnpm run build` (build Next.js limpio)
3. **Auditoría de contratos y reglas:**
   - Verificar alineación 1:1 de campos DTO/JSON (`serviceType`, `search`, `categoryId`, `medicalServiceIds`, `studyMedicalServiceIds`, `studyServiceRequestIds`, `studyClinicName`, `studyNotes`, `childEventualities`).
   - Verificar migración `1794400000000-AddServiceTypeToMedicalServices.ts` (`up`/`down` idempotentes, `CHK_medical_services_service_type`, `IDX_medical_services_service_type`).
   - Verificar cero imports de `@nestjs/swagger`, cero `any`, cero `...dto`, cero `@Inject(REQUEST)`, cero PHI en logs.
