# Especificación de Diseño — Bloque 1: Estabilización Crítica (Permisología, Hospitalización, Estudios, Relación de Servicios y Fixes WIP Inventario)

- **Fecha**: 2026-11-26
- **Estado**: Listo para Implementación (Spec-Driven)
- **Repositorios y Ramas**:
  - Backend (`c:\Users\User\Proyectos\sirca\sis-sirca`, rama `eventuality-emergency`)
  - Frontend (`c:\Users\User\Proyectos\sirca\sirca-front-app`, rama `add-eventualities`)
- **Documento Maestro**: `diseno_maestro_pendientes_sirca.md` (Bloque 1)
- **Glosario de Referencia**: [`GLOSSARY.md`](../../../GLOSSARY.md)

---

## 1. Contexto y Objetivos

El Bloque 1 aborda la **estabilización crítica** de SIS-SIRCA antes de construir nuevas funcionalidades en los Bloques 2–5. Resuelve vulnerabilidades de seguridad RBAC, inconsistencias de sesión/permisos en frontend, errores funcionales graves en Hospitalización y Estudios (`STUDY`), duplicación de órdenes en Consulta Médica, ausencia de trazabilidad/límites de frecuencia de servicios (`MedicalService`), y los defectos detectados en el WIP de Inventario Fase 1 y componentes generales.

### Objetivos Específicos
1. **Endurecer RBAC, Propiedad Clínica y Sesión (Backend & Frontend)**:
   - Cerrar escalada de privilegios en `PUT /doctors/me`, auto-aprobación de pagos en `PaymentBillingController`, creación de consultas con solo `read:contracts` y subida sin permisos/filtro en `POST /files/upload-receipt`.
   - Habilitar correctamente a `Medico Consultas` (con validación estricta de ownership `doctorId === user.doctorId && type === CONSULTATION`) y completar el modo solo lectura de `Medico Auditor`.
   - Sincronizar permisos en base de datos mediante migración (`1793600000000-SyncRbacPermissionsBloque1.ts`), alinear `sirca-session` a **8h** (igual al JWT backend), refrescar permisos vivos vía `GET /auth/me` y proteger páginas con `PagePermissionGuard`.
2. **Estabilizar Hospitalización**:
   - Aplicar tope estricto de cobertura en `finalizeEmergency`, preservar `cutoffDate`/`sourceFileUrl` y usar `updateLockedCoverageWithCap` en `updateExtractionDetails`, enviar botones interactivos `APPROVE_<id>` / `REJECT_<id>` por WhatsApp al solicitar hospitalización, cargar `person` en alertas de tope de `processConsumptionFile` y retornar advertencias no bloqueantes (`eligibilityWarnings`) en `PENDING_APPROVAL`.
   - Corregir textos dinámicos ("Hospitalización" vs "Emergencia"), filtro por tipo en `EventualitiesManager` y exclusión de auditores en `RequestHospitalizationModal`.
3. **Completar el Ciclo de Vida de Estudios (`STUDY`)**:
   - Permitir transiciones desde `SCHEDULED` hacia `WAITING_INVOICE` / `UNDER_ADMIN_REVIEW`, precargar `MedicalService` en hoja de consumo al crear `STUDY`, exigir **al menos 1 factura de proveedor** antes de liquidar en `CLOSED`, agrupar `LABORATORY`/`IMAGING`/`SPECIAL_STUDY` en una misma eventualidad `STUDY`, corregir `getTypeLabel`, reparar el enlace `/eventualities/:id/voucher` y habilitar edición en `STUDY && SCHEDULED`.
4. **Corregir Estudios en Consulta (`APS` y `CONSULTATION`)**:
   - Eliminar duplicación de `EventualityServiceRequest` en `saveApsConsultation` reemplazando únicamente las solicitudes `PENDING` (preservando `CONVERTED`), respetar `reportType` según `CONSULTATION` vs `APS`, implementar selector híbrido de `MedicalService` con badge informativo no bloqueante + botón `SPECIAL_STUDY` y permitir adjuntar órdenes al subir informe PDF externo.
5. **Persistir Relación de Servicios y Aplicar Límites de Frecuencia (`limitQuantity`)**:
   - Agregar `medical_service_id` en `eventualities` y `eventuality_extraction_details` (`1793600001000-AddMedicalServiceIdToEventualities.ts`).
   - Validar y bloquear el agotamiento de cupo (`MONTHLY` / `ANNUAL`) **únicamente en eventualidades ambulatorias (`APS`, `CONSULTATION`, `STUDY`)**, con exención explícita para `EMERGENCY` y `HOSPITALIZATION`.
6. **Corregir Bugs del WIP Inventario Fase 1 y Bugs Generales**:
   - Excluir lotes vencidos en FEFO (salvo `EXIT_EXPIRED`), añadir bloqueo `pessimistic_write` en entradas/salidas, añadir `@Transactional()` en `removeProduct`, corregir prioridad `initialBatch.unitCost` vs `boxCost`, duplicado de principio activo inactivo, mismatch `SUBSTRING` fuzzy, alcance de categoría en UI, total de variantes activas, limpieza de `description` en categoría, dividir DTOs/métodos sobre límite y añadir tests faltantes.
   - Reparar fallback S3 en `AdvisorPaymentsPanel.tsx` y eliminar rutas mock/Sentry expuestas en frontend.

---

## 2. Diagrama de Arquitectura y Flujos Críticos

```mermaid
flowchart TB
    subgraph FE["Frontend (sirca-front-app)"]
        AUTH_FE["Login /api/auth/login (8h) + /api/auth/me"]
        GUARD["PagePermissionGuard + Sidebar + Hooks condicionados"]
        APS_WS["ApsConsultationWorkspace (isReadOnlyAuditor + ApsServiceOrdersTab híbrido)"]
        EV_DET["EventualityDetailsPage (Hospitalización / STUDY SCHEDULED / Factura obligatoria)"]
    end

    subgraph BE_SEC["Backend Seguridad & RBAC (sis-sirca)"]
        AUTH_BE["AuthController GET /auth/me"]
        DOC_CTL["DoctorsController (UpdateMyDoctorProfileDto)"]
        PAY_CTL["PaymentBillingController (approve/reject/update:payments)"]
        AWS_CTL["FilesController (@RequirePermissions + fileFilter)"]
    end

    subgraph BE_EV["Backend Eventualidades (Sub-servicios <=300L, sin ampliar God Class)"]
        FACADE["EventualitiesService (Fachada delegadora)"]
        CLINICAL["EventualityClinicalAttentionService<br/>(saveApsConsultation + uploadMedicalReport + ownership)"]
        STUDY_SVC["EventualityStudyService<br/>(STUDY transitions + preload + limitQuantity)"]
        FIN_SVC["EventualityFinalizationService<br/>(finalizeEmergency cap + invoice STUDY + updateExtractionDetails)"]
        HOSP_SVC["EventualityHospitalizationService<br/>(WhatsApp botones + eligibilityWarnings)"]
        HELPERS["Helpers Puros<br/>(service-frequency-limit.helper.ts · consultation-ownership.helper.ts)"]
    end

    subgraph BE_INV["Backend Inventario Fase 1 Fixes (src/inventory)"]
        INV_STK["InventoryStockService (pessimistic_write + FEFO sin vencidos)"]
        INV_CAT["InventoryProducts / Variants / Categories / Ingredients"]
    end

    AUTH_FE <--> AUTH_BE
    GUARD --> EV_DET
    APS_WS --> CLINICAL
    EV_DET --> FIN_SVC
    EV_DET --> STUDY_SVC
    EV_DET --> HOSP_SVC
    FACADE --> CLINICAL
    FACADE --> STUDY_SVC
    FACADE --> FIN_SVC
    FACADE --> HOSP_SVC
    STUDY_SVC --> HELPERS
    CLINICAL --> HELPERS
    BE_INV --> INV_STK
    BE_INV --> INV_CAT
```

---

## 3. Reglas de Gobernanza y Límites Técnicos (`AGENTS.md`)

Dado que `src/eventualities/services/eventualities.service.ts` actualmente posee **2.529 líneas**, queda **estrictamente prohibido** añadir lógica de negocio dentro de ese archivo. Todo código nuevo o corregido para Bloque 1 en eventualidades debe vivir en **sub-servicios especializados (<= 250 líneas, <= 5 dependencias en constructor)** y **helpers puros (sin DI de NestJS ni TypeORM)**, manteniendo a `EventualitiesService` exclusivamente como fachada de delegación para los métodos afectados:

- **Servicios**: <= 200 líneas recomendadas, **<= 300 líneas límite duro**, **<= 5 inyecciones en constructor**.
- **Controladores**: <= 150 líneas recomendadas, **<= 250 líneas límite duro**, `@Param('id', ParseUUIDPipe)` obligatorio en todas las rutas con UUID.
- **Métodos**: <= 30 líneas recomendadas, **<= 50 líneas límite duro**.
- **DTOs**: **<= 150 líneas límite duro**, declarados como `class` con `readonly`, `@Transform` trim y `@ApiProperty` / `@ApiPropertyOptional`.
- **Transacciones y Efectos Secundarios**: `@Transactional()` con `resolveQueryRunner(undefined, this.dataSource)` en toda escritura multi-tabla. Notificaciones WhatsApp siempre vía `registerPostCommitHook(() => ...)` fuera de la transacción.
- **Tipado y Privacidad**: Cero `any`, cero `...dto` spread en entidades, cero `@Inject(REQUEST)`, cero `console.log`, **cero PHI/diagnósticos/cédulas en logs** (solo `eventualityId`, `contractPersonId`, `personId`, `requestId`).

---

## 4. Diseño Detallado por Sub-área y Migraciones de Base de Datos

### 4.1 Migraciones PostgreSQL

#### Migración 1: `1793600000000-SyncRbacPermissionsBloque1.ts`
Sincroniza permisos RBAC reales usados en el sistema y elimina permisos muertos:
1. **Sembrar permisos usados en código sin seed + permisos granulares nuevos**:
   - `read:advisor-payments` ('Consultar listado y conteo de pagos de asesores') -> asignar a roles que posean `read:payments` o `create:advisor-payments` + `admin`.
   - `create:persons`, `read:persons`, `delete:persons` -> asignar a roles que posean los equivalentes `*:contracts` + `admin`.
   - `read:all-contracts` -> asignar a `admin`.
   - `approve:payments`, `reject:payments` -> asignar a `admin` y a los roles que actualmente tengan `update:payments` (preservando operación existente sin permitir `create:advisor-payments` / `create:payments`).
   - `override:service-limits` ('Autorizar excepción administrativa de límite de frecuencia de servicios') -> asignar a `admin`.
2. **Eliminar los 16 permisos muertos del catálogo de servicios/exclusiones** (gestionados actualmente bajo `*:plans`):
   - `create:service-categories`, `read:service-categories`, `update:service-categories`, `delete:service-categories`
   - `create:medical-services`, `read:medical-services`, `update:medical-services`, `delete:medical-services`
   - `create:plan-services`, `read:plan-services`, `update:plan-services`, `delete:plan-services`
   - `create:contract-exclusions`, `read:contract-exclusions`, `update:contract-exclusions`, `delete:contract-exclusions`
3. **Eliminar permisos muertos no usados**:
   - `delete:billing`, `delete:payments`
4. **Orden de borrado**: eliminar primero de `role_permissions` por `permission_id`, luego de `permissions`. En `down()`, revertir de forma idempotente.

#### Migración 2: `1793600001000-AddMedicalServiceIdToEventualities.ts`
Agrega relación opcional al catálogo `medical_services` para trazabilidad y cálculo de límites de frecuencia:
1. Tabla `eventualities`:
   - `ADD COLUMN IF NOT EXISTS "medical_service_id" uuid NULL`
   - FK `FK_eventualities_medical_service` (`FOREIGN KEY ("medical_service_id") REFERENCES "medical_services"("id") ON DELETE SET NULL`)
   - Índice `IDX_eventualities_medical_service_id` sobre `("medical_service_id")`
2. Tabla `eventuality_extraction_details`:
   - `ADD COLUMN IF NOT EXISTS "medical_service_id" uuid NULL`
   - FK `FK_eed_medical_service` (`FOREIGN KEY ("medical_service_id") REFERENCES "medical_services"("id") ON DELETE SET NULL`)
   - Índice `IDX_eed_medical_service_id` sobre `("medical_service_id")`
3. Actualizar entidades TypeORM `Eventuality` (`src/eventualities/entities/eventuality.entity.ts`) y `EventualityExtractionDetail` (`src/eventualities/entities/eventuality-extraction-detail.entity.ts`) con `@ManyToOne('MedicalService', ...)` + `@JoinColumn(...)` + `@Index(...)`.

---

### 4.2 Sub-área 1.1: Permisología y Seguridad (Backend y Frontend)

#### Backend (`sis-sirca`)
1. **Endpoint `GET /auth/me` en `AuthController` (`src/auth/auth.controller.ts` & `src/auth/auth.service.ts`)**:
   - Protegido por `AuthGuard` (quitar `@Public()`).
   - Consulta al `User` activo en BD con `role.permissions` y retorna `{ userId, email, role, permissions, advisorId, doctorId }` frescos para eliminar permisos obsoletos en sesión.
2. **Cierre de escalada en `DoctorsController` (`src/doctors/doctors.controller.ts`, `src/doctors/doctors.service.ts`)**:
   - Crear `src/doctors/dto/update-my-doctor-profile.dto.ts` (solo campos editables por el propio médico: `firstName`, `lastName`, `typeIdentityCard`, `identityCard`, `graduationDate`, `specialty`, `mpps`, `comezu`, `phone`, `email`, `digitalSignatureUrl`, todos `readonly` y sanitizados con `@Transform` trim; **excluye** `canAttendAps`, `canScheduleConsultations`, `isMedicalAuditor`, `userId`, `isActive`, `defaultMedicalServiceId`).
   - `PUT /doctors/me` y `POST /doctors/me/signature`: decorar con `@RequirePermissions('attend:aps', 'attend:consultations', 'audit:medical')`.
   - En `DoctorsService.updateMyProfile(userId, dto)`: si `!user.doctorId`, lanzar `InvalidDomainOperationException('Tu usuario no posee un perfil médico asignado. Solicita al administrador su creación.')` (prohibida la auto-creación). Reemplazar `throw new Error(...)` del controlador por `InvalidDomainOperationException` / `BadRequestException`.
3. **Segregación de aprobación de pagos en `PaymentBillingController` (`src/billing/payments/controllers/payments-billing.controller.ts`)**:
   - `PATCH ['payments/:id/approve', 'payment/:id/approve']`: `@RequirePermissions('approve:payments', 'update:payments')` + `@Param('id', ParseUUIDPipe)`.
   - `PATCH ['payments/:id/reject', 'payment/:id/reject']`: `@RequirePermissions('reject:payments', 'update:payments')` + `@Param('id', ParseUUIDPipe)`.
   - `PATCH ['payments/:id/date', 'payment/:id/date']`: `@RequirePermissions('update:payments')` + `@Param('id', ParseUUIDPipe)`.
   - Queda eliminado `create:advisor-payments` y `create:payments` de estas tres rutas.
4. **Consultas programadas (`src/eventualities/controllers/eventuality-consultation.controller.ts`)**:
   - `POST /eventualities/consultations`: cambiar `@RequirePermissions` a `@RequirePermissions('create:eventualities', 'create:advisor-payments')` (removido `read:contracts`).
5. **Subida de recibos (`src/aws/controllers/aws.controller.ts`)**:
   - `POST /files/upload-receipt`: añadir `@RequirePermissions('create:advisor-payments', 'create:payments', 'create:contracts', 'update:contracts', 'update:eventualities')` y `fileFilter` estricto aceptando únicamente `['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp']` con límite `MAX_UPLOAD_FILE_SIZE`.
6. **Acceso de `Medico Consultas` y `Medico Auditor` en `EventualitiesController` (`src/eventualities/controllers/eventualities.controller.ts`)**:
   - Agregar `'attend:consultations'` y `'audit:medical'` en: `GET :id`, `GET :id/medical-report`, `GET :id/medical-report/pdf`, `GET :id/prescription/pdf`, `GET :id/service-orders/pdf`.
   - Agregar `'attend:consultations'` en `PATCH :id/medical-report` (validando ownership igual que en `POST`).
   - Agregar `ParseUUIDPipe` en `:id/pdf`, `:id/medical-report/pdf`, `:id/prescription/pdf`, `:id/service-orders/pdf`.
7. **Ownership de `Medico Consultas` (`src/eventualities/helpers/consultation-ownership.helper.ts`)**:
   - Regla pura `assertDoctorClinicalAccess({ userPermissions, userDoctorId, isMedicalAuditor, eventuality, action })`:
     - Si es `Medico Auditor` (`isMedicalAuditor` o `audit:medical` sin `attend:aps`/`attend:consultations`/`update:eventualities`): **bloquear toda escritura** (`UnauthorizedDomainException`).
     - Si tiene permisos globales (`update:eventualities`, `manage:eventualities`, `attend:aps`): acceso completo según flujo.
     - Si solo posee `attend:consultations`: exigir `eventuality.type === EventualityType.CONSULTATION` y `eventuality.doctorId === userDoctorId` (de lo contrario lanzar `UnauthorizedDomainException`).
   - Aplicado obligatoriamente en: `saveApsConsultation`, `uploadMedicalReport`, `updateMedicalReportData`, `rescheduleConsultation` y `cancelConsultation`.

#### Frontend (`sirca-front-app`)
1. **Sesión 8h y refresco vivo**:
   - `app/api/auth/login/route.ts`: cambiar `maxAge` de `sirca-session` a `60 * 60 * 8` (8 horas, igual a `access_token`).
   - `app/api/auth/me/route.ts`: al validar `sirca-session`, consultar `GET ${API_BASE_URL}/auth/me` reenviando cookie `access_token`; si el backend responde `401`, invalidar `sirca-session` y retornar `401`; si responde `200`, fusionar `role`, `permissions`, `advisorId`, `doctorId` frescos en la respuesta (y actualizar cookie si cambió).
   - `hooks/usePermissions.ts`: `refetchPermissions()` invoca `/api/auth/me` y actualiza el contexto compartido sin requerir re-login manual.
2. **Guard reutilizable `components/ui/PagePermissionGuard.tsx`**:
   - Props: `permission?: string`, `anyPermissions?: string[]`, `allPermissions?: string[]`, `children: React.ReactNode`.
   - Mientras `loading === true` muestra `<Spinner />`; si no cumple permisos, renderiza vista clara de *"Acceso Restringido"* con botón de retorno al panel permitido (`/dashboard/medico` para médicos o `/dashboard`).
   - Envolver cada página bajo `app/dashboard/*/page.tsx` con su requisito exacto alineado al `Sidebar.tsx`.
3. **Corrección de permisos en `Sidebar.tsx` y llamadas silenciosas 403**:
   - `Sidebar.tsx`:
     - `/dashboard/configuracion`: `anyPermissions: ['read:system-settings', 'manage:system-settings']` (sin `'read:plans'`).
     - `/dashboard/eventualidades`: `anyPermissions: ['read:eventualities', 'create:eventualities']` (sin `'read:contracts'`).
     - `/dashboard/operaciones/aps`: `anyPermissions: ['read:eventualities', 'create:eventualities']` (sin `'read:contracts'`, `'read:persons'`).
     - `/dashboard/clinica/admision`: `anyPermissions: ['create:eventualities']` (sin `'read:contracts'`, `'read:persons'`).
   - `hooks/usePendingPaymentsCount.ts`: aceptar `{ enabled?: boolean }`; en `Sidebar.tsx` pasar `enabled: canAny(['read:payments', 'read:advisor-payments'])` para no ejecutar polling cuando el usuario no tiene permisos de pagos.
   - `app/dashboard/page.tsx`: pasar flag `enabled: can('read:statistics')` a `useStatistics`, `useAffiliationStats` y `useAdvisors` (evitando fetches 403 al montar para roles sin estadísticas).
   - `components/dashboard/inventory/InventoryManager.tsx`: llamar `useSystemSettings` con `enabled: canAny(['read:system-settings', 'manage:system-settings'])`.
   - `components/dashboard/eventualities/EventualityDetailsPage.tsx`: corregir `canApproveOrReject` eliminando `|| !role` (solo `hasRole('admin') || hasRole('superadmin') || canAny(['approve:eventualities', 'manage:eventualities', 'update:eventualities'])`).
4. **Modo Solo Lectura de `Medico Auditor` y Fix de `Medico Consultas`**:
   - `ApsConsultationWorkspace.tsx`: consultar `getDoctor(doctorId)` cuando exista `doctorId` para calcular `isReadOnlyAuditor = Boolean(myProfile?.isMedicalAuditor) || (can('audit:medical') && !can('attend:aps') && !can('attend:consultations'))`.
   - Pasar `isReadOnlyAuditor` a `ApsEvaluationTab`, `ApsPrescriptionTab` y `ApsServiceOrdersTab` (deshabilitar inputs, editores, botones agregar/eliminar y presets).
   - En `ApsConsultationWorkspace.tsx` pie de página: ocultar el botón *"Finalizar y Firmar Consulta"* cuando `isReadOnlyAuditor === true`.
   - `DoctorConsultationsCalendarView.tsx`: cuando `isReadOnlyAuditor` o usuario tenga permisos de supervisión (`read:eventualities`, `manage:doctors`), mostrar selector de médico (`GET /doctors`) para filtrar el calendario por especialista.
   - `DoctorDashboardManager.tsx`: cargar primero `getDoctor(doctorId)` si hay `doctorId`, y **solo llamar a `getDoctorQueue('QUEUE')` / `getDoctorQueue('ATTENDED')` cuando `canAps || isAuditor`** (evitando 403 para `Medico Consultas`).

---

### 4.3 Sub-área 1.2: Hospitalización

#### Backend (`sis-sirca`)
1. **Liquidación con tope en `EventualityFinalizationService.finalizeEmergency(id)`**:
   - Al liquidar una eventualidad (`EMERGENCY`, `HOSPITALIZATION`, `STUDY`, etc.), calcular la cobertura disponible real antes de descontar usando `calculateCoverageCapAndExcess` (`initialCoverage`, `consumedCoverage`, `otherReservedCoverage = Math.max(0, reservedCoverage - currentReserved)`, `requiredCoverageWithFactor = totalCoverageToDeduct`).
   - `cappedCoverageToDeduct = capResult.effectiveLockedAmount` (nunca supera la cobertura disponible del período; el excedente queda como `patientExcessAmount` a cargo del paciente, sin alterar `totalCost`).
   - Actualizar `coveragePeriodService.releaseAndDeductCoverage(periodId, lockedToRelease, cappedCoverageToDeduct, manager)` y persistir `eventuality.totalCoverageDeducted = cappedCoverageToDeduct`.
   - Descripciones dinámicas en `EventualityMovement` según `eventuality.type`: `"Hospitalización"`, `"Estudio"` o `"Emergencia"` (si hay múltiples ítems de servicio, distribuir o registrar proporcionalmente en los movimientos sin que la suma de `coverageDeductedAmount` exceda `cappedCoverageToDeduct`).
2. **Edición de detalles en `EventualityFinalizationService.updateExtractionDetails(id, dto)`**:
   - Ampliar `UpdateExtractionItemDto` (`src/eventualities/dto/update-extraction-details.dto.ts`) con campos opcionales `cutoffDate?: string | null`, `sourceFileUrl?: string | null`, `medicalServiceId?: string | null`.
   - Preservar `cutoffDate`, `sourceFileUrl` y `medicalServiceId` en cada renglón al guardar (si vienen en el DTO o rescatando por `id` del renglón previo antes de reemplazar).
   - Cuando `eventuality.type === EventualityType.HOSPITALIZATION`, usar `coveragePeriodService.updateLockedCoverageWithCap(...)` en vez de `updateLockedCoverageAmount(...)` para no bloquear con excepción cuando el corte diario supera el tope de póliza.
3. **Notificaciones y advertencias no bloqueantes en `EventualityHospitalizationService` & `processConsumptionFile`**:
   - En `processConsumptionFile`: cargar relación `relations: ['coveragePeriod', 'person']` para que el nombre real del paciente aparezca en alertas WhatsApp de tope.
   - En `EventualityHospitalizationService.requestHospitalization`:
     - Evaluar exclusiones médicas del afiliado (`ContractPersonExclusion`), estado de carencia de reactivación (`contract.reactivationEligibleAt > now`) y, si se envía `medicalServiceId`, `evaluateServiceEligibility(...)`, retornando `eligibilityWarnings: HospitalizationEligibilityWarning[]` adjuntos a la respuesta sin bloquear la creación en `PENDING_APPROVAL`.
     - En `registerPostCommitHook`, usar `getConsumptionAlertConfig()` y enviar notificación interactiva con plantilla y botones `['APPROVE_' + saved.id, 'REJECT_' + saved.id]` mediante `metaWhatsappService.sendTemplateMessage(...)` (con fallback a texto si no hay plantilla configurada, manteniendo log seguro sin PHI).
   - Mantener `EventualityHospitalizationService` con **<= 5 dependencias** (inyectando `DataSource`, `CoveragePeriodService`, `SystemSettingsService`, `MetaWhatsappService`) y métodos <= 50 líneas.

#### Frontend (`sirca-front-app`)
1. `EventualityDetailsPage.tsx`:
   - Textos dinámicos según `currentEv.type === 'HOSPITALIZATION'` vs `'STUDY'` vs `'EMERGENCY'` (títulos de tarjeta de aprobación, razón de ingreso, placeholder de informe y mensajes de liquidación).
   - Enviar `cutoffDate`, `sourceFileUrl` y `medicalServiceId` en `handleSaveExtractionDetails` (y en `EventualityDetailModal.tsx` si aplica).
2. `EventualitiesManager.tsx`:
   - Agregar selector de filtro por `EventualityType` (`ALL`, `EMERGENCY`, `HOSPITALIZATION`, `APS`, `CONSULTATION`, `STUDY`) conectado a `fetchEventualities({ type })`.
3. `RequestHospitalizationModal.tsx`:
   - Filtrar médicos activos excluyendo `doc.isMedicalAuditor` en el selector.
   - Mostrar las `eligibilityWarnings` devueltas (si existen) en un banner informativo tras solicitar.

---

### 4.4 Sub-área 1.3: Eventualidad de Estudios (`STUDY`)

#### Ciclo de Vida Acordado para `STUDY`
```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: createGeneralEventuality / createFromRequests\n(Precarga MedicalService en hoja de consumo)
    SCHEDULED --> WAITING_INVOICE: uploadMedicalReport\n(sin ítems de consumo aún)
    SCHEDULED --> UNDER_ADMIN_REVIEW: uploadMedicalReport (con ítems)\nO processConsumptionFile\nO updateExtractionDetails
    WAITING_INVOICE --> UNDER_ADMIN_REVIEW: processConsumptionFile / updateExtractionDetails
    WAITING_INVOICE --> CLOSED: finalizeEmergency\n(EXIGE >= 1 Factura de Proveedor)
    UNDER_ADMIN_REVIEW --> CLOSED: finalizeEmergency\n(EXIGE >= 1 Factura de Proveedor)
```

#### Backend (`sis-sirca`)
1. `EventualityStudyService.createStudyFromGeneral` / `createStudyFromRequests` (o integrado vía delegación en `EventualityStudyService`):
   - Al crear `STUDY` vía `POST /eventualities/general` con `medicalServiceId`, precargar automáticamente el `MedicalService` seleccionado en `EventualityExtractionDetail` (`category: ConsumptionCategory.SERVICIO`, `medicalServiceId`, `itemName: validatedService.name`, `quantity: 1`, `unitCost`, `totalCost`, `calculatedSalePrice`, `status: ExtractionStatus.ADDED`), igual que `createFromRequests`.
   - Permitir en `createFromRequests` recibir solicitudes mixtas de tipos `LABORATORY`, `IMAGING` y `SPECIAL_STUDY` cuando `dto.type === EventualityType.STUDY`.
2. **Transiciones fuera de `SCHEDULED`**:
   - En `uploadMedicalReport`: si `eventuality.status === EventualityStatus.CLINIC_PROCESS || eventuality.status === EventualityStatus.SCHEDULED`: establecer `dischargeDate` si falta, y transicionar a `UNDER_ADMIN_REVIEW` si `existingDetailsCount > 0` o a `WAITING_INVOICE` si `existingDetailsCount === 0`.
   - En `processConsumptionFile`: permitir `EventualityStatus.SCHEDULED` (en particular para `STUDY` y `CONSULTATION`) entre los estados válidos; al procesar, pasar a `UNDER_ADMIN_REVIEW`.
   - En `updateExtractionDetails`: permitir `EventualityStatus.SCHEDULED` cuando `eventuality.type === EventualityType.STUDY`; al guardar ítems, avanzar `SCHEDULED -> UNDER_ADMIN_REVIEW`.
3. **Factura de proveedor obligatoria en `STUDY`**:
   - En `EventualityFinalizationService.finalizeEmergency`: `isInvoiceMandatory = [EMERGENCY, HOSPITALIZATION, STUDY].includes(eventuality.type)`. Si no existe al menos 1 `EventualityProviderInvoice`, lanzar `InvalidDomainOperationException('Debe registrar al menos una factura fiscal del proveedor antes de liquidar la eventualidad.')`.

#### Frontend (`sirca-front-app`)
1. `PendingServiceRequestsSection.tsx`:
   - Agrupar tipos de estudio (`['LABORATORY', 'IMAGING', 'SPECIAL_STUDY']`) bajo la categoría operativa `'STUDY'` para permitir seleccionar y derivar en conjunto hacia una sola eventualidad `STUDY`.
   - Actualizar `getTypeLabel` para mapear explícitamente `'LABORATORY'`, `'IMAGING'`, `'SPECIAL_STUDY'`, `'STUDY'`, `'CONSULTATION'`, `'HOSPITALIZATION'`.
2. `OperativeActionModal.tsx`:
   - Reemplazar el enlace roto `/eventualities/${createdEventuality.id}/voucher` por `/eventuality/${createdEventuality.id}` + botón directo para descargar el PDF del voucher vía `downloadVoucherPdf(createdEventuality.id)`.
3. `EventualityDetailsPage.tsx`:
   - Actualizar `canEditPhase`: incluir `(currentEv.type === 'STUDY' && currentEv.status === 'SCHEDULED')`.
   - Actualizar el bloque de liquidación (líneas 3448-3462) para tratar `'STUDY'` con factura fiscal de proveedor **obligatoria** (misma regla que `'EMERGENCY'` y `'HOSPITALIZATION'`, solo `'APS'` y `'CONSULTATION'` quedan opcionales).

---

### 4.5 Sub-área 1.4: Estudios en Consulta (`APS` y `CONSULTATION`)

#### Backend (`sis-sirca`)
1. **Sincronización sin duplicados en `EventualityClinicalAttentionService.saveApsConsultation`**:
   - Cuando `dto.serviceRequests !== undefined`:
     - Consultar las `EventualityServiceRequest` existentes para `eventualityId`.
     - Eliminar **únicamente** las que estén en `ServiceRequestStatus.PENDING`.
     - Mantener intactas las que estén en `CONVERTED` o `CANCELLED` (y evitar recrear duplicados cuyos IDs o servicios ya fueron convertidos si el payload los incluye con estado `CONVERTED` o por `id` existente).
     - Insertar los nuevos registros en `PENDING`.
2. **Tipo de informe correcto**:
   - Al marcar `completeConsultation = true`, asignar `report.reportType`:
     - Si `eventuality.type === EventualityType.CONSULTATION`: `'INFORME DE CONSULTA MÉDICA ESPECIALIZADA'`.
     - En `APS` (y resto de atención primaria): `'INFORME DE ATENCIÓN PRIMARIA EN SALUD (APS)'`.
3. **Órdenes al subir informe PDF externo (`uploadMedicalReport`)**:
   - Extender `UploadMedicalReportDto` con `serviceRequests?: ServiceRequestItemDto[]` (transformando JSON string si llega por `multipart/form-data` mediante `@Transform` seguro).
   - Si vienen `serviceRequests` en `uploadMedicalReport`, sincronizar las órdenes `PENDING` igual que en `saveApsConsultation` dentro de `@Transactional()`.

#### Frontend (`sirca-front-app`)
1. `ApsServiceOrdersTab.tsx`:
   - Agregar botón `+ Estudio Especial` (`SPECIAL_STUDY`).
   - Implementar selector híbrido conectado al catálogo de `MedicalService` (con búsqueda filtrada por tipo/categoría) que:
     - Al elegir un servicio del catálogo, guarda `medicalServiceId` y `serviceName` y consulta la evaluación de cobertura del afiliado (`evaluateServiceEligibility` / baremo del plan) mostrando un **badge informativo** (`Cubierto`, `Excluido`, `En carencia`, `No en plan`) **sin bloquear** la emisión de la orden por parte del médico.
     - Permite escribir texto libre si el estudio no existe en el catálogo (`medicalServiceId: undefined`).
   - Respetar `isReadOnlyAuditor` deshabilitando todos los controles de edición.
2. **Modal de Informe PDF externo (`DoctorConsultationsCalendarView.tsx` y `EventualityDetailsPage.tsx`)**:
   - Permitir adjuntar órdenes de estudio/derivación (`serviceRequests`) al subir un informe PDF externo de consulta.

---

### 4.6 Sub-área 1.5: Relación de Servicios y Límites de Frecuencia

#### Regla de Negocio Exacta
- Toda eventualidad creada con `medicalServiceId` persiste dicho UUID en `eventualities.medical_service_id`, y los renglones asociados en `eventuality_extraction_details.medical_service_id`.
- **Evaluación de Frecuencia (`PlanService.limitType` y `PlanService.limitQuantity`)**:
  - Aplica **exclusivamente a eventualidades ambulatorias**: `APS`, `CONSULTATION`, `STUDY`.
  - **Exención explícita**: `EMERGENCY` y `HOSPITALIZATION` **nunca** incrementan el contador de límite ni se bloquean por `limitQuantity`.
  - Para `MONTHLY`: cuenta eventualidades ambulatorias (`type IN ('APS', 'CONSULTATION', 'STUDY')`, `status NOT IN ('CANCELLED', 'REJECTED')`) del `contractPersonId` + `medicalServiceId` dentro del mes calendario actual en `America/Caracas`.
  - Para `ANNUAL`: cuenta eventualidades ambulatorias (`status NOT IN ('CANCELLED', 'REJECTED')`) dentro del `coveragePeriodId` activo vigente.
  - Si `usedCount >= limitQuantity`:
    - Por defecto lanza `InvalidDomainOperationException` indicando cupo consumido vs límite (`usedCount / limitQuantity`).
    - Si el DTO incluye `overrideFrequencyLimit: true` con `frequencyOverrideReason` no vacío **y** el usuario posee permiso `override:service-limits` o `manage:eventualities`, se permite el registro guardando la justificación en `notes` (sin registrar PHI en logs).

#### Componentes Backend
- Helper puro `src/eventualities/helpers/service-frequency-limit.helper.ts` + `.spec.ts`:
  - `isEventualityTypeSubjectToFrequencyLimit(type: EventualityType): boolean` (`APS`, `CONSULTATION`, `STUDY` -> `true`; `EMERGENCY`, `HOSPITALIZATION` -> `false`).
  - `resolveFrequencyPeriodWindow(limitType: PlanServiceLimitType, now?: Date)` (ventana mensual Caracas o anual).
  - `evaluateServiceFrequencyLimit({ eventualityType, limitType, limitQuantity, usedCount })` -> unión discriminada `{ allowed: true; remaining: number | null } | { allowed: false; reason: string; usedCount: number; limitQuantity: number }`.
- Servicio `src/eventualities/services/service-frequency.service.ts` + `.spec.ts` (<= 120 líneas, <= 3 deps): consulta en BD conteo de `Eventuality` (y si hay ítems en `EventualityExtractionDetail` vinculados al `medicalServiceId` en eventualidades ambulatorias) y aplica el helper puro y la lógica de override autorizado.

---

### 4.7 Sub-área 1.6: Fixes del WIP Inventario Fase 1 y Bugs Generales

#### Backend (`src/inventory/`)
1. **Exclusión de lotes vencidos en FEFO (`inventory-domain.helper.ts`)**:
   - Agregar parámetro `options?: { excludeExpired?: boolean; referenceDate?: Date }` en `allocateFefoBatches` (por defecto `excludeExpired: true` cuando `movementType !== EXIT_EXPIRED`).
   - Un lote con `expirationDate < todayCaracasIso` es excluido de salidas normales (`EXIT_DISPENSATION`, `EXIT_EVENTUALITY`, `EXIT_NURSING_APPLICATION`, etc.) y solo elegible para `EXIT_EXPIRED` o ajuste negativo.
2. **Bloqueo pesimista en concurrencia (`inventory-stock.service.ts`)**:
   - En `registerBatchEntry` y `registerStockExit`, consultar `variant` y `batches` con `lock: { mode: 'pessimistic_write' }` dentro de `@Transactional()`.
3. **Transacción en `removeProduct` (`inventory-products.service.ts`)**:
   - Decorar `removeProduct(id)` con `@Transactional()` y usar `resolveQueryRunner(undefined, this.dataSource).manager` para el `softRemove` conjunto de `variants` y `product`.
4. **Prioridad de `initialBatch.unitCost` (`inventory-variants.service.ts`)**:
   - En `createVariantInternal`: `costPerBox: dto.initialBatch.costPerBox ?? (dto.initialBatch.unitCost !== undefined ? undefined : dto.boxCost)` para no sobreescribir un `unitCost` explícito del lote inicial con el `boxCost` por defecto de la variante.
5. **Principios activos desactivados (`inventory-active-ingredients.service.ts`)**:
   - En `create`: verificar coincidencia exacta en todos los registros (incluyendo `isActive: false`); si existe un registro inactivo con igual `normalizedName`, reactivarlo actualizando `isActive: true`, `aliases` y `therapeuticGroup`; si está activo, lanzar `EntityAlreadyExistsException`.
6. **Limpieza de `description` en categoría (`inventory-categories.service.ts` y `inventory-category.dto.ts`)**:
   - Permitir `description?: string | null` en `UpdateInventoryCategoryDto` (`@IsOptional()`, `@ValidateIf((_, v) => v !== null)`, `@IsString()`) para permitir limpiar a `null`.
7. **Cumplimiento estricto `AGENTS.md` en `src/inventory/`**:
   - Dividir DTOs >150L:
     - `create-inventory-variant.dto.ts` (212L -> <= 130L) extrayendo `create-initial-batch.dto.ts` e `ingredient-concentration.dto.ts`.
     - `update-inventory-product.dto.ts` (189L -> <= 110L) extrayendo `update-inventory-variant.dto.ts`.
     - `inventory-stock.dto.ts` (151L -> <= 120L) extrayendo `query-inventory.dto.ts` (preservando el contrato de `GET /inventory/products` que retorna `InventoryProduct[]` para compatibilidad con `useInventory.ts`; la paginación con `PaginationQueryDto` sobre `GET /inventory/movements` se introduce en Bloque 2).
   - Refactorizar métodos >50L en `inventory-products.service.ts`, `inventory-variants.service.ts`, `inventory-stock.service.ts` extrayendo helpers privados cohesivos (<= 40L c/u).
   - Añadir `@ApiProperty` / `@ApiPropertyOptional` en los DTOs de inventario.
   - Añadir tests unitarios faltantes: `inventory-search.helper.spec.ts` e `inventory-code-generator.helper.spec.ts`.

#### Frontend (`sirca-front-app`)
1. `components/dashboard/inventory/inventory-constants.ts` y `InventoryProductFormModal.tsx`:
   - Alinear `bestFuzzySuggestion`: aceptar `matchType === 'SUBSTRING' || matchType === 'FUZZY'` (cualquier match con `similarity >= minSimilarity` cuando no haya `exactItem`), y habilitar botón *"Crear de todas formas"* (`forceCreate: true`) en el flujo de principios activos.
   - En `InventoryProductFormModal.tsx`: inicializar `categoryId` con la primera categoría compatible con `typeScope === 'AMBOS' || typeScope === nextType`.
2. `components/dashboard/inventory/InventoryCategoryFormModal.tsx`:
   - Enviar `description: description.trim() || null` al editar para permitir vaciar la descripción.
3. `components/dashboard/inventory/InventoryProductsList.tsx`:
   - Filtrar `activeVariants = variants.filter((v) => v.isActive)` antes de calcular `totalStock`, `hasOut` y `hasLow` en la cabecera del producto.
4. `hooks/useInventory.ts`:
   - Eliminar el `fetch` duplicado dentro de `useEffect` y reutilizar `fetchAll()` con limpieza de montaje segura.
5. `components/dashboard/payments/AdvisorPaymentsPanel.tsx`:
   - Corregir el flujo de envío cuando el OCR falla o está en curso: si existe `file` y aún no hay `uploadedUrl`, intentar subir a `/files/upload-receipt` antes de validar `!finalUrl`, eliminando la validación temprana muerta que hacía inalcanzable el fallback S3.
6. **Eliminar rutas debug/mock expuestas**:
   - Eliminar `app/sentry-example-page/page.tsx`, `app/api/sentry-example-api/route.ts`, `app/api/mock/advisors/route.ts` y `app/api/mock/statistics/route.ts` (y sus carpetas vacías).

---

## 5. Estrategia de Pruebas y Criterios de Aceptación

1. **Pruebas Unitarias TDD (Vitest en `sis-sirca`)**:
   - `service-frequency-limit.helper.spec.ts`: cobertura 100% de límites `MONTHLY`/`ANNUAL`/`UNLIMITED` en `APS`/`CONSULTATION`/`STUDY` y exención garantizada en `EMERGENCY`/`HOSPITALIZATION`.
   - `consultation-ownership.helper.spec.ts`: matriz completa de roles (`Medico`, `Medico Consultas`, `Medico Auditor`, `admin`).
   - `eventuality-finalization.service.spec.ts`: tope de cobertura en `finalizeEmergency`, `STUDY` bloqueado sin factura y cerrado con factura, preservación de `cutoffDate`/`sourceFileUrl` y `updateLockedCoverageWithCap` en `HOSPITALIZATION`.
   - `eventuality-study.service.spec.ts`: transiciones `SCHEDULED -> WAITING_INVOICE / UNDER_ADMIN_REVIEW`, precarga en `createGeneralEventuality`, agrupación mixta en `STUDY`, límite de frecuencia con/sin override.
   - `eventuality-clinical-attention.service.spec.ts`: no duplicación de `serviceRequests` en `saveApsConsultation`, preservación de `CONVERTED`, `reportType` correcto para `CONSULTATION` vs `APS`, órdenes en `uploadMedicalReport`.
   - `eventuality-hospitalization.service.spec.ts`: envío de botones `APPROVE_`/`REJECT_`, `eligibilityWarnings` no bloqueantes, relación `person` en alerta de consumo.
   - `doctors.service.spec.ts`, `payments-billing.controller.spec.ts`, `aws.controller.spec.ts`, `eventualities.controller.spec.ts`: pruebas de permisos, `UpdateMyDoctorProfileDto` sin escalada, `fileFilter` de recibos.
   - `inventory-domain.helper.spec.ts`, `inventory-stock.service.spec.ts`, `inventory-variants.service.spec.ts`, `inventory-active-ingredients.service.spec.ts`, `inventory-products.service.spec.ts`, `inventory-search.helper.spec.ts`, `inventory-code-generator.helper.spec.ts`.
2. **Verificación Global**:
   - Backend: `npm run check-types`, `npm run audit:lines` (cero archivos nuevos o modificados >300L, y reducción o cero aumento de deuda en `EventualitiesService`), `npm run test`, `npm run build`.
   - Frontend: `pnpm exec tsc --noEmit` y `pnpm run build` (o `lint`).
