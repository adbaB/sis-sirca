# Plan de Implementación — Bloque 3: Personal SIRCA APS, Pantalla TV Cola Sala de Espera y Consultas vía WhatsApp (Fairness)

- **Fecha:** 2026-11-26
- **Spec de Referencia:** [`2026-11-26-bloque3-operacion-aps-cola-whatsapp-design.md`](../specs/2026-11-26-bloque3-operacion-aps-cola-whatsapp-design.md)
- **Repositorios:** `sis-sirca` (`c:\Users\User\Proyectos\sirca\sis-sirca`) y `sirca-front-app` (`c:\Users\User\Proyectos\sirca\sirca-front-app`)
- **Reglas Obligatorias (`AGENTS.md`):** Ciclo TDD Red → Green en helpers y sub-servicios, servicios ≤ 200–300 líneas, controladores ≤ 150–250 líneas, ≤ 5 dependencias en constructor, `@Transactional()`, `ParseUUIDPipe`, cero `any`, cero `...dto`, cero PHI en logs.

---

## Fase 3A: Personal SIRCA para APS (Contratos Internos + Metadatos de Dispensación)

### 3A.1. Migración y Entidades (`sis-sirca`)
1. Crear migración `src/database/migrations/1794000000000-AddInternalStaffContractAndDispensationMetadata.ts`:
   - Agregar columna `is_internal_staff BOOLEAN NOT NULL DEFAULT false` a `contracts` + índice parcial `IDX_contracts_is_internal_staff`.
   - Crear tabla `staff_dispensation_records` con FKs explícitas (`contract_id`, `contract_person_id`, `eventuality_id`, `inventory_movement_id`, `authorizer_user_id`, `created_by_user_id`), índices en todas las FKs y `CHECK` constraints de texto no vacío.
2. Actualizar `src/contracts/entities/contract.entity.ts` agregando `isInternalStaff: boolean`.
3. Crear entidad `src/inventory/entities/staff-dispensation-record.entity.ts`.

### 3A.2. Helpers Puros TDD y Servicios de Exclusión (`sis-sirca`)
1. **TDD Helper Contrato Interno:**
   - Crear `src/contracts/helpers/staff-contract.helper.spec.ts` (Red) y `src/contracts/helpers/staff-contract.helper.ts` (Green): `isBillingExemptContract(contract)`, `resolveInternalContractFinancialDefaults()`.
2. **TDD Helper Dispensación Personal:**
   - Crear `src/inventory/helpers/staff-dispensation.helper.spec.ts` (Red) y `src/inventory/helpers/staff-dispensation.helper.ts` (Green): `requiresStaffDispensationMetadata()`, `validateStaffDispensationMetadata()`.
3. **Exclusión en Facturación, Mora, Comisiones y Proyecciones:**
   - Actualizar `src/contracts/dto/create-contract-full.dto.ts` y `src/contracts/dto/create-contract.dto.ts` (`isInternalStaff?: boolean`).
   - Actualizar `src/contracts/services/contract-creation.service.ts` (forzar comisión `0`, retención `0`, omitir factura inicial cuando `isInternalStaff = true`, sin `...dto` spread en nuevas asignaciones).
   - Actualizar `src/contracts/services/contract-affiliation.service.ts` (omitir `addAffiliateInclusionLineToActiveInvoice` y mantener `monthlyAmount = 0` si `contract.isInternalStaff = true`).
   - Actualizar `src/billing/crons/generate-monthly-invoices.cron.ts` + `.spec.ts` (filtrar `isInternalStaff: false`).
   - Actualizar `src/billing/invoices/services/invoice-generation.service.ts` + `.spec.ts` (guard `InvalidDomainOperationException` si `preContract.isInternalStaff`).
   - Actualizar `src/contracts/crons/contract-suspension.cron.ts` + `.spec.ts` y `src/contracts/crons/contract-inactivation.cron.ts` + `.spec.ts` (filtrar y proteger `isInternalStaff: false`).
   - Actualizar `src/contracts/repositories/contract-query.repository.ts`, `src/reports/projection-report.service.ts`, `src/reports/reports.service.ts` (filtrar `isInternalStaff: false` / `is_internal_staff = false`), y añadir únicamente el filtro `AND c.is_internal_staff = false` en `src/reports/sip-commissions.service.ts` sin alterar su lógica de cálculo (diferida al backlog de Bloque 5).
4. **Reutilización APS y Dispensación Auditada:**
   - Actualizar `src/eventualities/services/eventualities.service.ts` (`createAps`) y `src/eventualities/services/eventuality-consultation.service.ts` (`scheduleConsultation`) para permitir apertura cuando `contract.isInternalStaff === true` aunque `remainingCoverage === 0`.
   - Crear DTOs `src/inventory/dto/staff-dispensation-metadata.dto.ts` y `src/inventory/dto/find-staff-dispensations.dto.ts` (extendiendo `PaginationQueryDto`, con `@ApiProperty`).
   - Crear `src/inventory/services/staff-dispensation.service.ts` + `.spec.ts` (≤ 150L).
   - Integrar validación/registro de metadatos en `src/inventory/services/inventory-stock.service.ts` (`registerStockExit`), `src/inventory/controllers/inventory-stock.controller.ts` (`GET /inventory/staff-dispensations`) y en los servicios de Bloque 2 `NursingTreatmentExecutionService.executeOrder` y `EventualityInventoryService.dispatchFromInventory` (exigiendo `staffDispensation` cuando la eventualidad pertenece a un contrato `isInternalStaff === true`).

### 3A.3. Frontend Personal SIRCA (`sirca-front-app`)
1. Actualizar `lib/types.ts` (`isInternalStaff` en `Contract`, `StaffDispensationMetadata`, `StaffDispensationRecord`).
2. Actualizar `components/dashboard/payments/ContractCreationForm.tsx` y `components/dashboard/contracts/ContractDetails.tsx` con toggle/badge **"Personal Interno SIRCA (Exento de facturación)"**.
3. Actualizar `components/dashboard/operations/ApsOperationsManager.tsx` y `components/dashboard/verification/OperativeActionModal.tsx` con badge `"Personal SIRCA"`.
4. Actualizar `components/dashboard/inventory/InventoryStockExitModal.tsx` (y hooks `hooks/useInventory.ts`) para solicitar obligatoriamente **Motivo clínico**, **Departamento**, **Cargo** y **Autorizador** cuando el destino pertenezca a personal SIRCA.

---

## Fase 3B: Pantalla TV Cola de Pacientes (Sala de Espera)

### 3B.1. Migración y Entidad (`sis-sirca`)
1. Crear migración `src/database/migrations/1794100000000-AddQueueDisplayColumnsAndPermission.ts`:
   - Agregar `queue_number VARCHAR(20) NULL` y `called_at TIMESTAMPTZ NULL` a `eventualities` + índices `IDX_eventualities_queue_display` y `IDX_eventualities_queue_daily_number`.
   - Sembrar permiso `'read:queue-display'`, crear rol `'Pantalla Sala de Espera'` con únicamente `'read:queue-display'`, y asignar `'read:queue-display'` a `'admin'`, `'Operador'`, `'Medico'`.
2. Actualizar `src/eventualities/entities/eventuality.entity.ts` con `queueNumber` y `calledAt`.

### 3B.2. Helper Cero-PHI, Servicio y Controlador Segregado (`sis-sirca`)
1. **TDD Helper Cola TV:**
   - Crear `src/eventualities/helpers/aps-queue-display.helper.spec.ts` (Red) y `src/eventualities/helpers/aps-queue-display.helper.ts` (Green): `formatNextQueueNumber`, `formatQueueShortName`, `classifyQueueStage` (`WAITING` vs `CALLED_IN_CONSULTATION`), `buildQueueDisplaySnapshot` (verificando ausencia absoluta de PHI).
2. **Servicio y Controlador de Cola (`EventualityQueueService` & `EventualityQueueController`):**
   - Crear `src/eventualities/dto/queue-display-response.dto.ts` (clases con `@ApiProperty`, `readonly`).
   - Crear `src/eventualities/services/eventuality-queue.service.ts` + `.spec.ts` (≤ 200L): `assignDailyQueueNumber(em, admissionDate)`, `claimPatient(eventualityId, userId)` (fija `doctorId` + `calledAt`, emite `aps.queue.updated` post-commit), `getQueueDisplaySnapshot()`, `getQueueDisplayStream()` (Observable con heartbeat 25s).
   - Delegar `EventualitiesService.claimPatient` hacia `EventualityQueueService.claimPatient` e invocar `assignDailyQueueNumber` en `createAps` (y al aprobar APS desde `PENDING_APPROVAL`).
   - Crear controlador segregado `src/eventualities/controllers/eventuality-queue.controller.ts` + `.spec.ts` (`@Controller('eventualities')`, ≤ 120L) con `GET queue-display` y `@Sse('queue-display/stream')` protegidos por `@RequirePermissions('read:queue-display')`.
   - Registrar en `src/eventualities/eventualities.module.ts`.
3. **Sesión Persistente TV (`AuthService` & `AuthController`):**
   - Actualizar `src/auth/auth.service.ts` y `src/auth/auth.controller.ts` (y tests): si los permisos del usuario son exclusivamente `['read:queue-display']`, firmar JWT con `expiresIn: '7d'` y cookie `maxAge` de 7 días (manteniendo `8h` para el resto).

### 3B.3. Frontend Pantalla TV y Auto-refresco (`sirca-front-app`)
1. Actualizar `app/api/auth/login/route.ts` para alinear `maxAge` cuando `permissions` es exclusivamente `['read:queue-display']`.
2. Crear Route Handler de streaming SSE sin buffering `app/api/queue-display/stream/route.ts`.
3. Crear `hooks/useQueueDisplay.ts` (SSE primario + fallback automático polling 5s + detección de nuevo llamado para disparar timbre).
4. Crear `components/dashboard/queue/WaitingRoomTvDisplay.tsx` (alto contraste, pantalla completa, reloj Caracas, timbre Web Audio API con toggle mute en `localStorage`, cero PHI) y página `app/dashboard/sala-espera/page.tsx` con `PagePermissionGuard` (`read:queue-display`).
5. Agregar enlace *"Pantalla Sala de Espera"* en `components/dashboard/Sidebar.tsx`.
6. Actualizar `components/dashboard/operations/ApsOperationsManager.tsx` y `components/dashboard/medical/DoctorDashboardManager.tsx`:
   - Auto-refresco cada 10s (con toggle pausa y control `document.visibilityState`).
   - Badge de turno `queueNumber` (`A-001`) y distinción visual **`En Consulta`** (`calledAt != null`) vs **`En Cola Médica`**.

---

## Fase 3C: Motor de Reparto Justo (Fairness) Backend + Backoffice

### 3C.1. Migración, Entidad y System Settings (`sis-sirca`)
1. Crear migración `src/database/migrations/1794200000000-AddConsultationFairnessColumnsAndSettings.ts`:
   - Agregar `booking_pool`, `priority_tier`, `booking_channel`, `fairness_override_reason`, `is_medical_follow_up` a `eventualities` + `CHECK` constraints + índices compuestos `IDX_eventualities_fairness_cp` y `IDX_eventualities_fairness_doctor_slot`.
   - Sembrar permiso `'consultations:override-fairness'` asignado a `'admin'` y `'Operador'`.
   - Sembrar las 11 llaves `CONSULTATION_FAIRNESS_*` en `system_settings`.
2. Crear enum/tipos `src/eventualities/enums/consultation-fairness.enum.ts` (`BookingPool`, `PriorityTier`, `BookingChannel`) y actualizar `src/eventualities/entities/eventuality.entity.ts`.

### 3C.2. Helper Puro TDD, Servicio y Controlador Fairness (`sis-sirca`)
1. **TDD Helper Fairness:**
   - Crear `src/eventualities/helpers/appointment-fairness.helper.spec.ts` (Red) y `src/eventualities/helpers/appointment-fairness.helper.ts` (Green):
     - `classifyPriorityTier(count90d, config)` (`LOW` 0–1, `MEDIUM` 2–3, `HIGH` 4+).
     - `resolveHorizonDays(tier, config)` (30 / 14 / 7 días).
     - `partitionDailyReservedSlots(enabledSlots, reservedPct)` (40% determinístico).
     - `isReservedPoolReleased(slotDateTime, now, releaseHours)` (`< 48h` → `true`).
     - `evaluateFairnessBooking(...)` (conteo 90d, tope mensual 2, futura activa 1, exención control médico, cálculo `nextOpeningDate`, rechazo de override fuera de `BACKOFFICE`).
2. **Servicio Fairness (`ConsultationFairnessService`):**
   - Crear `src/eventualities/services/consultation-fairness.service.ts` + `.spec.ts` (≤ 230L, ≤ 5 dependencias):
     - Lectura de parámetros desde `SystemSettingsService`.
     - `getFairnessStatus(contractPersonId)` y `getEligibleAvailability(query)` (con `nextOpeningDate`).
     - `acquireLockAndEvaluate(em, input)` ejecutando `SELECT pg_advisory_xact_lock(hashtext($1))` sobre `${doctorId}:${dateStr}` y verificando permiso `consultations:override-fairness` + motivo obligatorio si `overrideFairness === true`.
3. **Controlador y Conexión con Consultas (cumpliendo ≤ 5 deps y ≤ 300L):**
   - Extraer `rescheduleConsultation`, `cancelConsultation`, `getDoctorConsultationsCalendar` y `assertNotAuditor` desde `EventualityConsultationService` hacia `src/eventualities/services/eventuality-consultation-lifecycle.service.ts` + `.spec.ts` (≤ 160L, 3 deps).
   - Crear `src/eventualities/dto/consultation-fairness.dto.ts` (DTOs `GetConsultationFairnessStatusDto`, `GetConsultationAvailabilityDto` con `@ApiProperty`, `@IsUUID`, `@Transform(trim)`).
   - Crear `src/eventualities/controllers/eventuality-consultation-fairness.controller.ts` + `.spec.ts` (`@Controller('eventualities')`, ≤ 120L).
   - Actualizar `src/eventualities/controllers/eventuality-consultation.controller.ts` (inyectar `EventualityConsultationLifecycleService` para `reschedule`/`cancel`/`calendar`), `src/eventualities/dto/schedule-consultation.dto.ts`, y `src/eventualities/services/eventuality-consultation.service.ts` + `.spec.ts` (queda en ≤ 190L y exactamente 5 deps: `DataSource`, `CoveragePeriodService`, `DoctorScheduleService`, `ServiceFrequencyService`, `ConsultationFairnessService`, leyendo `DEFAULT_SERVICE_PRICE_FACTOR` vía `consultationFairnessService.getDefaultServicePriceFactor()`).
   - Registrar nuevos providers/controladores en `src/eventualities/eventualities.module.ts`.

### 3C.3. Frontend Backoffice Fairness (`sirca-front-app`)
1. Actualizar `lib/types.ts` y `hooks/useEventualities.ts` con tipos y métodos `getConsultationFairnessStatus`, `getConsultationAvailability`.
2. Actualizar componente/modal de agendamiento de consulta médica para mostrar Tier (🟢/🟡/🔴), contadores (90d, mes actual, futura activa), disponibilidad por pool, `nextOpeningDate` si bloqueado, y bloque de Override condicional al permiso `consultations:override-fairness` con motivo obligatorio.
3. Actualizar vista de configuración (`/dashboard/configuracion`) para administrar parámetros `CONSULTATION_FAIRNESS_*`.

---

## Fase 3D: Creación de Consultas vía WhatsApp (Meta Flow)

### 3D.1. Configuración, Definición de Flow y Estados (`sis-sirca`)
1. Actualizar `src/config/configurations.ts` agregando `meta.consultationFlowId` (`process.env.META_CONSULTATION_FLOW_ID`).
2. Extraer construcción de payloads interactivos/Flow en `src/chatbot/helpers/whatsapp-flow-payload.helper.ts` + `.spec.ts` y parametrizar `sendFlowMessage` en `src/chatbot/services/meta-whatsapp.service.ts` sin ampliar su tamaño base (idealmente reduciéndolo ≤ 300L), manteniendo compatibilidad con el flujo de pagos.
3. Actualizar `src/chatbot/enums/steps.enum.ts` (`AWAITING_CONSULTATION_FLOW_INTERACTION`) y `src/chatbot/interfaces/userState.interface.ts` (`flow_type`, `consultation_flow_message_id`).
4. Crear `src/chatbot/flow/consultation-flow.json` (Meta Flow v7.3 / Data API v3.0 con las 4 pantallas de identificación, beneficiario, médico/fecha y confirmación de turno).

### 3D.2. Handlers de Flow, Servicio de Agendamiento WhatsApp y Pruebas (`sis-sirca`)
1. Crear handlers en `src/chatbot/steps/flowHandlersImp/` (≤ 120L c/u) con sus `.spec.ts`:
   - `fetchConsultationAffiliates.handler.ts` + `.spec.ts`
   - `fetchConsultationDoctors.handler.ts` + `.spec.ts`
   - `fetchConsultationSlots.handler.ts` + `.spec.ts`
2. Crear `src/chatbot/services/chatbot-consultation.service.ts` + `.spec.ts` (≤ 150L):
   - Procesa `nfm_reply` de consulta, ejecuta `EventualityConsultationService.scheduleConsultation({ ..., bookingChannel: BookingChannel.WHATSAPP })`, maneja errores de concurrencia/fairness retornando mensaje claro con `nextOpeningDate`, y envía resumen de cita al paciente.
3. Actualizar `src/chatbot/services/meta-flow.service.ts` + `.spec.ts` (validar acciones de consulta en `actionRouter` manteniendo ≤ 180L y delegando a `FLOW_HANDLERS`).
4. Actualizar `src/chatbot/services/chatbot.service.ts` + `.spec.ts`:
   - Añadir botón `'Agendar Consulta 🩺'` (`id: 'agendar_consulta'`) en `handleGreeting`.
   - Manejar `'agendar_consulta'` → `initConsultationFlow`.
   - Enrutar `nfm_reply` de consulta hacia `ChatbotConsultationService`.
5. Actualizar `src/chatbot/chatbot.module.ts` registrando los nuevos handlers y `ChatbotConsultationService`.

---

## Verificación Final Obligatoria (`AGENTS.md`)

Ejecutar en ambos repositorios tras completar cada fase y al cierre del Bloque 3:

1. **Backend (`c:\Users\User\Proyectos\sirca\sis-sirca`):**
   ```powershell
   npm run audit:lines
   npm run check-types
   npm run test
   npm run build
   ```
2. **Frontend (`c:\Users\User\Proyectos\sirca\sirca-front-app`):**
   ```powershell
   pnpm exec tsc --noEmit
   pnpm build
   ```
3. **Checklist de Revisión:**
   - Ningún archivo nuevo o editado excede 300L (servicios) / 250L (controladores) / 150L (DTOs).
   - Cero `any`, cero `...dto` spreads, cero `@Inject(REQUEST)`, `ParseUUIDPipe` en todo `:id`, `@Transactional()` + `pg_advisory_xact_lock` en concurrencia, cero PHI en `/eventualities/queue-display` y en logs.
