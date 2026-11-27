# Plan de Implementación — Bloque 1: Estabilización Crítica

- **Fecha**: 2026-11-26
- **Spec de Referencia**: [`2026-11-26-bloque1-estabilizacion-critica-design.md`](../specs/2026-11-26-bloque1-estabilizacion-critica-design.md)
- **Repositorios**: `sis-sirca` (backend) y `sirca-front-app` (frontend)
- **Regla de Oro (`AGENTS.md`)**: Ciclo TDD (*Red → Green → Refactor*) en helpers y sub-servicios; prohibido ampliar `eventualities.service.ts` (>2500L); servicios <= 300L, controladores <= 250L, DTOs <= 150L, métodos <= 50L, <= 5 dependencias en constructor, `@Transactional()`, `ParseUUIDPipe`, cero `any`, cero `...dto`, cero PHI en logs.

---

## Mapa de Paralelización para Workers (Hydrogen `workspace:share`)

Las fases están diseñadas para ejecutarse en **4 slices independientes en paralelo** (tras correr o validar las migraciones de Fase 1A), evitando colisiones de edición sobre un mismo archivo:

| Slice Paralelo | Alcance | Propiedad Exclusiva de Archivos |
| :--- | :--- | :--- |
| **Slice B1-A (Migraciones + Seguridad Backend)** | Migraciones RBAC & `medical_service_id`, `auth/me`, `doctors`, `billing/payments`, `aws`, `consultation-ownership.helper.ts` | `src/database/migrations/1793600000000-*`, `1793600001000-*`, `src/auth/*`, `src/doctors/*`, `src/billing/payments/controllers/*`, `src/aws/*`, `src/eventualities/helpers/consultation-ownership.helper*` |
| **Slice B1-B (Eventualidades Backend: Hosp, STUDY, Consulta, Servicios)** | Sub-servicios `eventuality-finalization`, `eventuality-study`, `eventuality-clinical-attention`, `service-frequency`, `service-frequency-limit.helper`, `eventuality-hospitalization.service.ts` y delegación en fachada/controladores | `src/eventualities/entities/*`, `src/eventualities/dto/*`, `src/eventualities/helpers/service-frequency-limit.helper*`, `src/eventualities/services/eventuality-finalization.service*`, `eventuality-study.service*`, `eventuality-clinical-attention.service*`, `service-frequency.service*`, `eventuality-hospitalization.service*`, `eventualities.controller*`, `eventuality-consultation.controller*` |
| **Slice B1-C (Inventario Fase 1 Fixes Backend)** | Fixes FEFO, `pessimistic_write`, `@Transactional()` en `removeProduct`, `unitCost`, `active-ingredients`, `categories`, split de DTOs/métodos, `@ApiProperty`, specs faltantes | `src/inventory/**` |
| **Slice B1-D (Frontend Completo Bloque 1)** | Sesión 8h + `/api/auth/me` + `PagePermissionGuard` + `Sidebar` + `Medico Auditor/Consultas` + Hospitalización + `STUDY` + `ApsServiceOrdersTab` híbrido + Inventario UI fixes + `AdvisorPaymentsPanel` + limpieza mocks/Sentry | `c:\Users\User\Proyectos\sirca\sirca-front-app/**` |

---

## Fase 1A — Migraciones de Base de Datos y Entidades (`sis-sirca`)

### Paso 1A.1: Migración RBAC `1793600000000-SyncRbacPermissionsBloque1.ts`
- **Crear**: `src/database/migrations/1793600000000-SyncRbacPermissionsBloque1.ts`
- **Acciones `up`**:
  1. Insertar/asegurar permisos: `read:advisor-payments`, `create:persons`, `read:persons`, `delete:persons`, `read:all-contracts`, `approve:payments`, `reject:payments`, `override:service-limits` (`ON CONFLICT ("name") DO UPDATE`).
  2. Asignar todos los anteriores al rol `admin`; asignar `read:advisor-payments` a roles con `read:payments` o `create:advisor-payments`; asignar `*:persons` a roles con `*:contracts`; asignar `approve:payments` y `reject:payments` a roles con `update:payments`.
  3. Eliminar de `role_permissions` y luego de `permissions` los 16 permisos muertos (`create|read|update|delete` de `service-categories`, `medical-services`, `plan-services`, `contract-exclusions`) más `delete:billing` y `delete:payments`.
- **Acciones `down`**: Restaurar los permisos eliminados (y reasignar a `admin`) y remover los permisos nuevos sembrados en esta migración.

### Paso 1A.2: Migración `1793600001000-AddMedicalServiceIdToEventualities.ts` y Entidades
- **Crear**: `src/database/migrations/1793600001000-AddMedicalServiceIdToEventualities.ts`
  - `eventualities.medical_service_id` (`uuid NULL`) + `FK_eventualities_medical_service` (`ON DELETE SET NULL`) + `IDX_eventualities_medical_service_id`.
  - `eventuality_extraction_details.medical_service_id` (`uuid NULL`) + `FK_eed_medical_service` (`ON DELETE SET NULL`) + `IDX_eed_medical_service_id`.
- **Modificar**:
  - `src/eventualities/entities/eventuality.entity.ts`: añadir `medicalServiceId?: string | null` y `@ManyToOne('MedicalService')`.
  - `src/eventualities/entities/eventuality-extraction-detail.entity.ts`: añadir `medicalServiceId?: string | null` y `@ManyToOne('MedicalService')`.

---

## Fase 1B — Seguridad, RBAC y Auth Backend (`sis-sirca`)

### Paso 1B.1: Helper puro `consultation-ownership.helper.ts` + TDD
- **Crear (TDD Red -> Green)**:
  - `src/eventualities/helpers/consultation-ownership.helper.spec.ts`
  - `src/eventualities/helpers/consultation-ownership.helper.ts`
- **Casos de prueba TDD**:
  1. Rechaza cualquier mutación cuando `isMedicalAuditor === true` o rol solo tiene `audit:medical`.
  2. Permite a `Medico Consultas` (`attend:consultations` sin `attend:aps`/`update:eventualities`) operar sobre `type === CONSULTATION` donde `eventuality.doctorId === userDoctorId`.
  3. Rechaza a `Medico Consultas` cuando `eventuality.doctorId !== userDoctorId` o cuando `eventuality.type !== CONSULTATION` (ej. `APS` o `EMERGENCY`).
  4. Permite a roles con `update:eventualities` / `manage:eventualities` / `attend:aps` operar dentro de su flujo clínico.

### Paso 1B.2: Endpoint `GET /auth/me`
- **Modificar**:
  - `src/auth/auth.service.ts`: agregar método `getAuthenticatedProfile(userId: string)` consultando `User` con `role.permissions`.
  - `src/auth/auth.controller.ts`: agregar `@Get('me')` protegido por `AuthGuard` usando `@CurrentUser()`.
- **Pruebas**: añadir casos en `src/auth/auth.service.spec.ts` y `src/auth/auth.controller.spec.ts` verificando retorno actualizado de permisos y `401`/`EntityNotFoundException` si el usuario no existe o está inactivo.

### Paso 1B.3: Hardening de `DoctorsController`, `PaymentBillingController`, `FilesController`, `EventualityConsultationController`
- **Crear**: `src/doctors/dto/update-my-doctor-profile.dto.ts` (DTO estricto con `readonly` + `@Transform` trim + `@ApiPropertyOptional`, sin campos de privilegio).
- **Modificar**:
  - `src/doctors/doctors.controller.ts`: añadir `@RequirePermissions('attend:aps', 'attend:consultations', 'audit:medical')` en `PUT /doctors/me` y `POST /doctors/me/signature`; usar `UpdateMyDoctorProfileDto`; reemplazar `throw new Error(...)` por `InvalidDomainOperationException`.
  - `src/doctors/doctors.service.ts`: bloquear auto-creación en `updateMyProfile` si `!user.doctorId`; asignar propiedades explícitamente sin `...dto`.
  - `src/billing/payments/controllers/payments-billing.controller.ts`: cambiar permisos de `approve`, `reject`, `date` a `approve:payments`/`update:payments`, `reject:payments`/`update:payments` y `update:payments`; añadir `ParseUUIDPipe` en `:id`.
  - `src/eventualities/controllers/eventuality-consultation.controller.ts`: remover `'read:contracts'` de `POST /eventualities/consultations`.
  - `src/aws/controllers/aws.controller.ts`: añadir `@RequirePermissions(...)` y `fileFilter` estricto (PDF, JPG, PNG, WebP) en `POST /files/upload-receipt`.
- **Pruebas TDD**: actualizar/crear `doctors.service.spec.ts`, `doctors.controller.spec.ts`, `payments-billing.controller.spec.ts`, `aws.controller.spec.ts`.

---

## Fase 1C — Sub-servicios de Eventualidades: Hospitalización, `STUDY`, Consulta y Límites de Frecuencia (`sis-sirca`)

### Paso 1C.1: Pure Helper y Servicio de Límites de Frecuencia (`limitQuantity`)
- **Crear (TDD Red -> Green)**:
  - `src/eventualities/helpers/service-frequency-limit.helper.spec.ts`
  - `src/eventualities/helpers/service-frequency-limit.helper.ts`
  - `src/eventualities/services/service-frequency.service.spec.ts`
  - `src/eventualities/services/service-frequency.service.ts` (<= 120L, <= 3 deps)
- **Casos de prueba TDD**:
  1. `isEventualityTypeSubjectToFrequencyLimit` retorna `true` para `APS`, `CONSULTATION`, `STUDY` y `false` para `EMERGENCY`, `HOSPITALIZATION`.
  2. `MONTHLY` bloquea cuando `usedCount >= limitQuantity` dentro del mes actual Caracas; `ANNUAL` bloquea cuando `usedCount >= limitQuantity` en el `coveragePeriodId` activo.
  3. `UNLIMITED` o `limitQuantity === null` siempre permite.
  4. `EMERGENCY` y `HOSPITALIZATION` nunca se bloquean ni se suman al conteo, incluso si `limitQuantity === 1` ya fue agotado por consultas previas.
  5. Override administrativo (`overrideFrequencyLimit: true` + `frequencyOverrideReason` + permiso `override:service-limits` / `manage:eventualities`) permite continuar y rechaza si falta permiso o motivo.

### Paso 1C.2: Sub-servicio `EventualityFinalizationService` (Hospitalización Cap + `STUDY` Factura + `updateExtractionDetails`)
- **Crear (TDD Red -> Green)**:
  - `src/eventualities/services/eventuality-finalization.service.spec.ts`
  - `src/eventualities/services/eventuality-finalization.service.ts` (<= 220L, <= 4 deps, `@Transactional()`)
- **Modificar**:
  - `src/eventualities/dto/update-extraction-details.dto.ts`: añadir `cutoffDate`, `sourceFileUrl`, `medicalServiceId` opcionales en `UpdateExtractionItemDto` con decoradores de validación y `@ApiPropertyOptional`.
- **Casos de prueba TDD**:
  1. `finalizeEmergency` en `HOSPITALIZATION` con consumo que excede póliza: descuenta máximo disponible (`effectiveLockedAmount`), preserva `patientExcessAmount` implícito, `remainingCoverage === 0` (nunca negativo), descripción de movimiento dice `"Hospitalización"`.
  2. `finalizeEmergency` en `STUDY`: falla si `providerInvoices.length === 0`, cierra en `CLOSED` si existe al menos 1 factura.
  3. `updateExtractionDetails` en `HOSPITALIZATION`: preserva `cutoffDate`, `sourceFileUrl` y `medicalServiceId`, y usa `updateLockedCoverageWithCap` sin fallar al alcanzar el tope de póliza.
  4. `updateExtractionDetails` en `STUDY` desde estado `SCHEDULED`: transiciona a `UNDER_ADMIN_REVIEW`.

### Paso 1C.3: Sub-servicio `EventualityStudyService` (`STUDY` Lifecycle + Preload + Frequency Check)
- **Crear (TDD Red -> Green)**:
  - `src/eventualities/services/eventuality-study.service.spec.ts`
  - `src/eventualities/services/eventuality-study.service.ts` (<= 220L, <= 5 deps, `@Transactional()`)
- **Modificar**:
  - `src/eventualities/dto/create-general-eventuality.dto.ts` y `src/eventualities/dto/create-from-requests.dto.ts`: añadir `overrideFrequencyLimit?: boolean`, `frequencyOverrideReason?: string`, y permitir `medicalServiceIds` en `CreateGeneralEventualityDto` si aplica.
- **Casos de prueba TDD**:
  1. `createGeneralEventuality` con `type = STUDY` y `medicalServiceId`: persiste `eventuality.medicalServiceId`, precarga 1 ítem en `EventualityExtractionDetail` con `medicalServiceId` y estado inicial `SCHEDULED`.
  2. `createFromRequests` con `type = STUDY` agrupando solicitudes `LABORATORY`, `IMAGING` y `SPECIAL_STUDY`: las convierte todas en 1 eventualidad `STUDY` con sus renglones precargados.
  3. Bloquea por `limitQuantity` en `APS`/`CONSULTATION`/`STUDY` y exime `EMERGENCY`/`HOSPITALIZATION`.
  4. Transición desde `SCHEDULED` en `STUDY`: al procesar hoja de consumo pasa a `UNDER_ADMIN_REVIEW`; al subir informe médico pasa a `WAITING_INVOICE` (sin consumo) o `UNDER_ADMIN_REVIEW` (con consumo).

### Paso 1C.4: Sub-servicio `EventualityClinicalAttentionService` (Consulta APS/Especializada + PDF Externo)
- **Crear (TDD Red -> Green)**:
  - `src/eventualities/services/eventuality-clinical-attention.service.spec.ts`
  - `src/eventualities/services/eventuality-clinical-attention.service.ts` (<= 220L, <= 4 deps, `@Transactional()`)
- **Modificar**:
  - `src/eventualities/dto/upload-medical-report.dto.ts`: añadir `serviceRequests?: ServiceRequestItemDto[]` con parseo seguro de JSON string en `multipart/form-data`.
  - `src/eventualities/dto/save-aps-consultation.dto.ts`: añadir `id?: string` opcional en `ServiceRequestItemDto` para trazabilidad en sincronización.
- **Casos de prueba TDD**:
  1. `saveApsConsultation`: guardar borrador y luego finalizar **no duplica** `EventualityServiceRequest`; reemplaza solo los `PENDING` y mantiene intactos los `CONVERTED`.
  2. `saveApsConsultation` con `type = CONSULTATION`: asigna `reportType = 'INFORME DE CONSULTA MÉDICA ESPECIALIZADA'`; con `type = APS`: `'INFORME DE ATENCIÓN PRIMARIA EN SALUD (APS)'`.
  3. `saveApsConsultation` / `uploadMedicalReport` invocados por `Medico Consultas`: valida ownership (`doctorId === user.doctorId && type === CONSULTATION`).
  4. `uploadMedicalReport` en `STUDY` y `CONSULTATION` desde `SCHEDULED`: transiciona correctamente a `WAITING_INVOICE` / `UNDER_ADMIN_REVIEW` y guarda `serviceRequests` adjuntas si vienen en el multipart.

### Paso 1C.5: Hardening de `EventualityHospitalizationService`, `EventualityConsultationService`, Controladores y Fachada
- **Modificar**:
  - `src/eventualities/services/eventuality-hospitalization.service.ts` (ajustar constructor a <= 4 deps usando `DataSource` repositories): agregar evaluación no bloqueante de exclusiones/carencia retornando `{ eventuality, eligibilityWarnings }` (o propiedad calculada sin romper contrato existente), usar `getConsumptionAlertConfig()` y enviar botones `APPROVE_<id>` / `REJECT_<id>` en `registerPostCommitHook`.
  - `src/eventualities/services/eventuality-consultation.service.ts`: integrar `assertDoctorClinicalAccess`, `ServiceFrequencyService` y persistir `eventuality.medicalServiceId`.
  - `src/eventualities/services/eventualities.service.ts`: delegar `finalizeEmergency`, `updateExtractionDetails`, `saveApsConsultation`, `uploadMedicalReport`, `createGeneralEventuality`, `createFromRequests` a los nuevos sub-servicios y cargar `'person'` en `processConsumptionFile`; **no añadir lógica nueva inline**.
  - `src/eventualities/controllers/eventualities.controller.ts`: añadir `'attend:consultations'` y `'audit:medical'` en `GET :id`, `GET :id/medical-report`, `GET :id/medical-report/pdf`, `GET :id/prescription/pdf`, `GET :id/service-orders/pdf`; `'attend:consultations'` en `PATCH :id/medical-report`; `ParseUUIDPipe` en todas las rutas PDF; pasar `@CurrentUser() user` a `uploadMedicalReport` y `updateMedicalReportData` para validar ownership.
  - `src/eventualities/eventualities.module.ts`: registrar y exportar los 4 sub-servicios nuevos.
- **Pruebas**: actualizar `eventuality-hospitalization.service.spec.ts`, `eventuality-consultation.service.spec.ts`, `eventualities.controller.spec.ts` y `eventualities.service.spec.ts`.

---

## Fase 1D — Fixes del WIP de Inventario Fase 1 (`sis-sirca`)

### Paso 1D.1: Helpers Puros + Nuevos Specs
- **Modificar (TDD Red -> Green)**:
  - `src/inventory/helpers/inventory-domain.helper.ts` y `.spec.ts`: en `allocateFefoBatches`, agregar opción `excludeExpired = true` (comparando `expirationDate < todayCaracasIso`) para que salidas normales nunca despachen lotes vencidos, permitiendo únicamente cuando `excludeExpired = false` (`EXIT_EXPIRED`).
- **Crear (TDD Red -> Green)**:
  - `src/inventory/helpers/inventory-search.helper.spec.ts`
  - `src/inventory/helpers/inventory-code-generator.helper.spec.ts`

### Paso 1D.2: Servicios y DTOs de Inventario
- **Dividir DTOs (>150L) y añadir `@ApiProperty` / `@ApiPropertyOptional`**:
  - Crear `src/inventory/dto/create-initial-batch.dto.ts`, `src/inventory/dto/ingredient-concentration.dto.ts`, `src/inventory/dto/update-inventory-variant.dto.ts`, `src/inventory/dto/query-inventory.dto.ts` (preservando el contrato de filtros de `GET /inventory/products` con retorno `InventoryProduct[]` para compatibilidad con `useInventory.ts`; la paginación con `PaginationQueryDto` sobre `GET /inventory/movements` se introduce en Bloque 2).
  - Reducir `create-inventory-variant.dto.ts`, `update-inventory-product.dto.ts` e `inventory-stock.dto.ts` a <= 120L cada uno.
- **Modificar Servicios (métodos <= 50L)**:
  - `src/inventory/services/inventory-stock.service.ts` + `.spec.ts`: añadir `lock: { mode: 'pessimistic_write' }` en variante y lotes dentro de `registerBatchEntry` y `registerStockExit`; pasar `{ excludeExpired: dto.movementType !== InventoryMovementType.EXIT_EXPIRED }` a `allocateFefoBatches`; extraer helpers privados para mantener métodos <= 50L.
  - `src/inventory/services/inventory-products.service.ts` + `.spec.ts`: añadir `@Transactional()` + `resolveQueryRunner` en `removeProduct`; extraer métodos privados para mantener `createProduct` <= 50L.
  - `src/inventory/services/inventory-variants.service.ts` + `.spec.ts`: corregir `costPerBox` en `createVariantInternal` cuando `dto.initialBatch.unitCost !== undefined`; dividir `updateVariant` y `createVariantInternal` en helpers <= 50L.
  - `src/inventory/services/inventory-active-ingredients.service.ts` + `.spec.ts`: consultar duplicado sin filtrar `isActive`, reactivando si estaba inactivo o lanzando `EntityAlreadyExistsException` si está activo.
  - `src/inventory/services/inventory-categories.service.ts` y `src/inventory/dto/inventory-category.dto.ts`: permitir `description: null` para limpiar descripción al editar.

---

## Fase 1E — Estabilización y Hardening Frontend (`sirca-front-app`)

### Paso 1E.1: Sesión 8h, Permisos Vivos, `PagePermissionGuard` y Limpieza 403
- **Crear**:
  - `components/ui/PagePermissionGuard.tsx` (soporta `permission`, `anyPermissions`, `allPermissions`, muestra spinner durante carga y pantalla de acceso denegado con redirección segura).
- **Modificar**:
  - `app/api/auth/login/route.ts`: `sirca-session` `maxAge: 60 * 60 * 8`.
  - `app/api/auth/me/route.ts`: sincronizar permisos frescos contra `GET ${API_BASE_URL}/auth/me`.
  - `hooks/usePermissions.ts`: asegurar que `refetchPermissions` actualice el estado del proveedor desde `/api/auth/me`.
  - `hooks/usePendingPaymentsCount.ts`: aceptar `{ enabled?: boolean }` (`enabled: options?.enabled ?? true`).
  - `components/dashboard/Sidebar.tsx`: corregir `anyPermissions` en `/dashboard/configuracion`, `/dashboard/eventualidades`, `/dashboard/operaciones/aps`, `/dashboard/clinica/admision`; pasar `enabled: canAny(['read:payments', 'read:advisor-payments'])` a `usePendingPaymentsCount`.
  - `app/dashboard/page.tsx`: condicionar `useStatistics`, `useAffiliationStats` y `useAdvisors` a `can('read:statistics')`.
  - `components/dashboard/inventory/InventoryManager.tsx`: condicionar `useSystemSettings` a `canAny(['read:system-settings', 'manage:system-settings'])`.
  - `app/dashboard/**/page.tsx`: envolver todas las páginas del dashboard con `<PagePermissionGuard ...>`.

### Paso 1E.2: Modo Solo Lectura `Medico Auditor` y Fix `Medico Consultas`
- **Modificar**:
  - `components/dashboard/medical/ApsConsultationWorkspace.tsx`: consultar `getDoctor(doctorId)` para evaluar `myProfile?.isMedicalAuditor`, pasar `isReadOnlyAuditor` a `ApsEvaluationTab`, `ApsPrescriptionTab`, `ApsServiceOrdersTab` y ocultar botón *"Finalizar y Firmar Consulta"* en modo auditor.
  - `components/dashboard/medical/aps-workspace/ApsEvaluationTab.tsx`, `ApsPrescriptionTab.tsx`, `ApsServiceOrdersTab.tsx`: soportar `isReadOnlyAuditor?: boolean` deshabilitando inputs, editores y acciones de edición/borrado.
  - `components/dashboard/medical/DoctorDashboardManager.tsx`: evitar `getDoctorQueue` cuando `!canAps && !isAuditor` (impide 403 en `Medico Consultas`).
  - `components/dashboard/medical/DoctorConsultationsCalendarView.tsx`: añadir filtro por médico para `isReadOnlyAuditor` / supervisores y permitir adjuntar órdenes en modal de subida de informe PDF externo.

### Paso 1E.3: Hospitalización, `STUDY` y Estudios en Consulta (Frontend)
- **Modificar**:
  - `components/dashboard/eventualities/EventualityDetailsPage.tsx`:
    - Textos dinámicos `"Hospitalización"` / `"Estudio"` / `"Emergencia"`.
    - Corregir `canApproveOrReject` (sin `|| !role`).
    - Habilitar `canEditPhase` cuando `currentEv.type === 'STUDY' && currentEv.status === 'SCHEDULED'`.
    - Enviar `cutoffDate`, `sourceFileUrl`, `medicalServiceId` en `handleSaveExtractionDetails` (y en `EventualityDetailModal.tsx`).
    - Exigir al menos 1 factura de proveedor para liquidar `STUDY` (igual que `EMERGENCY` y `HOSPITALIZATION`).
  - `components/dashboard/eventualities/EventualitiesManager.tsx`: añadir filtro por `EventualityType`.
  - `components/dashboard/eventualities/RequestHospitalizationModal.tsx`: filtrar `!doc.isMedicalAuditor` y mostrar `eligibilityWarnings` si llegan en respuesta.
  - `components/dashboard/verification/PendingServiceRequestsSection.tsx`: permitir agrupar `LABORATORY`, `IMAGING`, `SPECIAL_STUDY` en una sola eventualidad `STUDY` y corregir `getTypeLabel`.
  - `components/dashboard/verification/OperativeActionModal.tsx`: reparar enlace `/eventualities/${id}/voucher` hacia `/eventuality/${id}` + descarga directa PDF.
  - `components/dashboard/medical/aps-workspace/ApsServiceOrdersTab.tsx` (y `aps-clinical-presets.ts` / `useApsConsultationForm.ts`): añadir botón `+ Estudio Especial` (`SPECIAL_STUDY`), selector híbrido de `MedicalService` (catálogo + texto libre) con badge informativo no bloqueante (`Cubierto` / `Excluido` / `En carencia` / `Fuera de plan`).

### Paso 1E.4: Fixes WIP Inventario UI, `AdvisorPaymentsPanel` y Limpieza de Rutas Debug
- **Modificar**:
  - `components/dashboard/inventory/inventory-constants.ts`: incluir `matchType === 'SUBSTRING'` en `bestFuzzySuggestion` y habilitar `forceCreate: true` en UI.
  - `components/dashboard/inventory/InventoryProductFormModal.tsx`: inicializar `categoryId` filtrando por `typeScope`.
  - `components/dashboard/inventory/InventoryCategoryFormModal.tsx`: enviar `description: description.trim() || null`.
  - `components/dashboard/inventory/InventoryProductsList.tsx`: calcular stock/alertas de cabecera excluyendo variantes inactivas.
  - `hooks/useInventory.ts`: eliminar doble `fetch` en `useEffect`.
  - `components/dashboard/payments/AdvisorPaymentsPanel.tsx`: subir archivo a `/files/upload-receipt` cuando `!uploadedUrl && file` antes de validar `!finalUrl` para hacer efectivo el fallback S3 cuando falla OCR.
- **Eliminar**:
  - `app/sentry-example-page/page.tsx`
  - `app/api/sentry-example-api/route.ts`
  - `app/api/mock/advisors/route.ts`
  - `app/api/mock/statistics/route.ts`

---

## Fase 1F — Verificación Final y Auditoría de Calidad (`AGENTS.md`)

Ejecutar en orden tras integrar todos los slices:
1. **Backend (`c:\Users\User\Proyectos\sirca\sis-sirca`)**:
   ```powershell
   npm run check-types
   npm run audit:lines
   npm run test
   npm run build
   ```
   - Verificar que **cero archivos nuevos o modificados** en Bloque 1 superen los límites (`<= 300L` servicios, `<= 250L` controladores, `<= 150L` DTOs, `<= 5` deps por constructor).
2. **Frontend (`c:\Users\User\Proyectos\sirca\sirca-front-app`)**:
   ```powershell
   pnpm exec tsc --noEmit
   pnpm run lint
   pnpm run build
   ```
3. **Smoke checks funcionales**:
   - Verificar en BD local/migraciones: `npm run migrations:run` (o `pnpm run migrations:run`) ejecuta `1793600000000` y `1793600001000` limpiamente y `npm run migrations:revert` (o `pnpm run migrations:revert`) funciona sin errores.
   - Comprobar que rutas `/sentry-example-page`, `/api/sentry-example-api` y `/api/mock/*` responden 404.
