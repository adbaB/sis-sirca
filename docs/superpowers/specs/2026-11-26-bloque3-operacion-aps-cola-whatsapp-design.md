# Especificación de Diseño — Bloque 3: Personal SIRCA en APS, Pantalla TV Cola Sala de Espera y Consultas vía WhatsApp con Reparto Justo (Fairness)

- **Fecha:** 2026-11-26
- **Estado:** Listo para Implementación
- **Repositorios / Alcance:**
  - **Backend (`sis-sirca`):** `src/contracts/`, `src/billing/`, `src/reports/`, `src/inventory/`, `src/eventualities/`, `src/auth/`, `src/system-settings/`, `src/chatbot/`, `src/database/migrations/`
  - **Frontend (`sirca-front-app`):** `app/dashboard/sala-espera/`, `app/api/queue-display/stream/`, `components/dashboard/queue/`, `components/dashboard/operations/`, `components/dashboard/medical/`, `components/dashboard/contracts/`, `components/dashboard/inventory/`, `components/dashboard/settings/`, `hooks/`, `lib/`
- **Referencias Normativas:** [`AGENTS.md`](../../../AGENTS.md), [`GLOSSARY.md`](../../../GLOSSARY.md)

---

## 1. Contexto, Objetivos y Arquitectura General

El **Bloque 3** completa tres capacidades operativas y asistenciales clave sobre el núcleo clínico APS, Inventario/Enfermería y Chatbot de SIRCA:

1. **Personal SIRCA para APS (3A):** Habilitar contratos internos exentos de facturación, cobranza, suspensión, comisiones y proyecciones (`is_internal_staff = true`), permitiendo afiliar colaboradores internos para que utilicen el 100% del flujo APS, Enfermería e Inventario con registro obligatorio de metadatos de respaldo al dispensar medicamentos/insumos.
2. **Pantalla TV de Cola de Pacientes en Sala de Espera (3B):** Proveer una pantalla dedicada modo televisor, alto contraste y **Cero-PHI** en tiempo real (SSE + fallback polling cada 5s + timbre sonoro opcional), diferenciando claramente pacientes **En espera** vs **Llamado / En consulta** mediante turno diario (`queue_number`) y marca temporal `called_at`, además de auto-refresco en los paneles operativos y médicos.
3. **Creación de Consultas vía WhatsApp + Reparto Justo / Fairness (3C y 3D):** Incorporar la opción **"Agendar Consulta"** en el menú de Helena mediante un **Meta Flow** conectado a un motor configurable de reparto justo (`ConsultationFairnessService` + `appointment-fairness.helper.ts`) que protege la equidad de acceso entre afiliados sin lista de espera ni penalización por no-show, con bloqueo transaccional concurrente (`pg_advisory_xact_lock`) y override administrativo auditable solo desde backoffice.

```mermaid
flowchart TB
    subgraph B3A ["3A: Personal SIRCA APS"]
        C["Contract (is_internal_staff = true)"] -->|Exento| BIL["Facturación / Mora / Comisiones / Proyecciones"]
        C -->|Reutiliza| APS_N["APS + Enfermería + Inventario"]
        APS_N -->|Exige respaldo| META["staff_dispensation_records\n(Motivo, Dpto/Cargo, Autorizador)"]
    end

    subgraph B3B ["3B: Cola APS y Pantalla TV"]
        ADM["Admisión APS\n(queue_number A-001)"] -->|DOCTOR_QUEUE| QSVC["EventualityQueueService"]
        MED["Médico reclama paciente\n(claimPatient -> called_at)"] --> QSVC
        QSVC -->|Evento aps.queue.updated| SSE["SSE Stream / Polling 5s\n(read:queue-display · Cero PHI)"]
        SSE --> TV["Pantalla TV /dashboard/sala-espera\n+ ApsOperationsManager + DoctorDashboardManager"]
    end

    subgraph B3C ["3C/3D: Consultas WhatsApp + Fairness"]
        WA["Helena WhatsApp\n(Agendar Consulta -> Meta Flow)"] --> CF["ConsultationFairnessService\n(Tiers 90d, 40% Pool <48h, Tope 2/mes)"]
        BO["Backoffice\n(Permiso override opcional)"] --> CF
        CF -->|pg_advisory_xact_lock| EC["EventualityConsultationService\n(Eventuality CONSULTATION SCHEDULED)"]
    end
```

---

## 2. Sub-bloque 3A: Personal SIRCA para APS

### 2.1. Modelo de Datos y Migración

**Archivo:** `src/database/migrations/1794000000000-AddInternalStaffContractAndDispensationMetadata.ts`

1. **Columna en `contracts`:**
   - `is_internal_staff` (`BOOLEAN NOT NULL DEFAULT false`)
   - Índice parcial: `IDX_contracts_is_internal_staff` sobre `contracts (id)` `WHERE "is_internal_staff" = true AND "deleted_at" IS NULL`.
2. **Nueva tabla `staff_dispensation_records`:**
   Registra de forma auditable cada solicitud o entrega de medicamentos/materiales médicos asociada a un afiliado perteneciente a un contrato `is_internal_staff = true`, ya sea desde salida directa de inventario (`EXIT_DISPENSATION`), aplicación de enfermería o despacho en eventualidad.
   - `id` (`uuid PRIMARY KEY DEFAULT uuid_generate_v4()`)
   - `contract_id` (`uuid NOT NULL`, FK `FK_staff_disp_contract` → `contracts(id)` ON DELETE RESTRICT, `@Index('IDX_staff_disp_contract_id')`)
   - `contract_person_id` (`uuid NOT NULL`, FK `FK_staff_disp_contract_person` → `contract_persons(id)` ON DELETE RESTRICT, `@Index('IDX_staff_disp_contract_person_id')`)
   - `eventuality_id` (`uuid NULL`, FK `FK_staff_disp_eventuality` → `eventualities(id)` ON DELETE SET NULL, `@Index('IDX_staff_disp_eventuality_id')`)
   - `inventory_movement_id` (`uuid NULL`, FK `FK_staff_disp_inv_movement` → `inventory_movements(id)` ON DELETE SET NULL, `@Index('IDX_staff_disp_inv_movement_id')`)
   - `clinical_reason` (`text NOT NULL`) — `CHECK (char_length(trim("clinical_reason")) >= 5)`
   - `staff_department` (`varchar(120) NOT NULL`) — `CHECK (char_length(trim("staff_department")) >= 2)`
   - `staff_role` (`varchar(120) NOT NULL`) — `CHECK (char_length(trim("staff_role")) >= 2)`
   - `authorizer_user_id` (`uuid NOT NULL`, FK `FK_staff_disp_authorizer` → `users(id)` ON DELETE RESTRICT, `@Index('IDX_staff_disp_authorizer_user_id')`)
   - `authorizer_name` (`varchar(180) NOT NULL`) — `CHECK (char_length(trim("authorizer_name")) >= 2)`
   - `authorized_at` (`timestamptz NOT NULL DEFAULT now()`)
   - `created_by_user_id` (`uuid NOT NULL`, FK `FK_staff_disp_created_by` → `users(id)` ON DELETE RESTRICT, `@Index('IDX_staff_disp_created_by_user_id')`)
   - `created_at` (`timestamptz NOT NULL DEFAULT now()`)

```mermaid
flowchart LR
    REQ["Solicitud / Entrega de Medicamento\n(Inventario, Enfermería o Eventualidad)"] --> CHK{"¿Contrato tiene\nis_internal_staff = true?"}
    CHK -->|No| STD["Flujo estándar de póliza / consumo"]
    CHK -->|Sí| VAL["Validar StaffDispensationMetadataDto\n(clinicalReason, staffDepartment,\nstaffRole, authorizerUserId)"]
    VAL -->|Incompleto| ERR["400 InvalidDomainOperationException"]
    VAL -->|Válido| TX["@Transactional()"]
    TX --> MOV["Descuento FEFO en InventoryStockService\n(InventoryMovement)"]
    TX --> REC["Insertar StaffDispensationRecord\nvinculado a movement/eventuality/cp"]
```

### 2.2. Reglas de Negocio e Invariantes de Exclusión

1. **Creación y Afiliación de Contrato Interno (`ContractCreationService` y `ContractAffiliationService`):**
   - `CreateContractFullDto` y `CreateContractDto` aceptan `isInternalStaff?: boolean` (default `false`), propagado explícitamente sin `...dto` spread.
   - Si `isInternalStaff === true`:
     - Se fuerzan `advisorCommission = 0`, `retentionPercentage = 0`, `monthlyAmount = 0`.
     - En `ContractCreationService.createFull`, el hook post-commit **omite** la llamada a `invoiceService.generateInvoiceForContract(...)` (solo genera el PDF contractual si aplica).
     - En `ContractAffiliationService.addBeneficiary`, al agregar un `AFILIADO` en un contrato `isInternalStaff === true`, **omite** `invoiceService.addAffiliateInclusionLineToActiveInvoice(...)` y no suma el monto del plan a `monthlyAmount` (`recalculateMonthlyAmount` mantiene `0` para contratos internos).
     - Los trabajadores internos pueden afiliarse con un plan interno (o plan estándar cuyo costo de cobro mensual no se factura en este contrato).
2. **Exclusión en Facturación, Mora y Reportes Financieros:**
   - `GenerateMonthlyInvoices` (`src/billing/crons/generate-monthly-invoices.cron.ts`): filtra `where: { status: In([ContractStatus.ACTIVE, ContractStatus.SUSPENDED]), isInternalStaff: false }`.
   - `InvoiceGenerationService.generateInvoiceForContract`: guard defensivo que lanza `InvalidDomainOperationException` (`ErrorCode.INVALID_DOMAIN_OPERATION`) si `preContract.isInternalStaff === true`.
   - `ContractSuspensionCron` y `ContractInactivationCron`: filtran `isInternalStaff: false` en sus queries y retornan `null` inmediatamente si `lockedContract.isInternalStaff === true`.
   - `ContractQueryRepository.findContractsForPipeline`: añade `qb.andWhere('contract.is_internal_staff = false')` para no distorsionar recaudación ni cuentas por cobrar.
   - `ProjectionReportService.buildReportData`: añade `AND c.is_internal_staff = false` en el SQL de proyección de cobros.
   - `SipCommissionsService`: añade únicamente el filtro `AND c.is_internal_staff = false` en las consultas SQL de comisiones, sin alterar las reglas de cálculo diferidas al backlog de Bloque 5.
   - `ReportsService.getContractDetailReport`: excluye contratos internos filtrando `isInternalStaff: false` (es decir, excluye los registros con `isInternalStaff: true`).
3. **Uso Clínico en APS, Enfermería e Inventario (`EventualitiesService`, `EventualityConsultationService`, `NursingTreatmentExecutionService`):**
   - Al crear una eventualidad `APS` (`createAps`) o `CONSULTATION` (`scheduleConsultation`) para un `ContractPerson` cuyo `contract.isInternalStaff === true`:
     - Si el contrato está `ACTIVE`, se crea/obtiene el `ContractCoveragePeriod` activo (`getOrCreateActivePeriod`), pero si `Number(period.remainingCoverage) <= 0` **no bloquea** la atención (la regla `isInternalStaff` permite operar con cobertura administrativa interna sin suspender por saldo `$0.00`, reservando `$0.00` si no hay bolsa financiera asignada, manteniendo `totalCost` para trazabilidad de costos internos).
     - En `Eventuality` / `ApsOperationsManager`, los casos de contratos `isInternalStaff === true` muestran la etiqueta informativa **"Personal SIRCA"** (sin exponer datos financieros a terceros ni bloquear por mora).
4. **Metadatos Obligatorios de Dispensación al Personal SIRCA:**
   - Helper puro `src/inventory/helpers/staff-dispensation.helper.ts`:
     - `isInternalStaffContract(contract?: { isInternalStaff?: boolean } | null): boolean`
     - `validateStaffDispensationMetadata(metadata?: StaffDispensationMetadataInput | null): ValidatedStaffDispensationMetadata` — verifica `clinicalReason` (≥5 chars), `staffDepartment` (≥2 chars), `staffRole` (≥2 chars), `authorizerUserId` (UUID válido).
   - Servicio dedicado `src/inventory/services/staff-dispensation.service.ts` (≤ 150 líneas):
     - `recordDispensation(em: EntityManager, input: RecordStaffDispensationInput): Promise<StaffDispensationRecord>` — verifica existencia y estado activo del usuario autorizador en `users`, resuelve `authorizerName` desde `User` (o nombre del perfil médico/usuario), y persiste `StaffDispensationRecord` dentro de la misma transacción `@Transactional()`.
   - Puntos de exigencia obligatoria:
     - `InventoryStockService.registerStockExit`: si se provee `contractPersonId` (o `eventualityId` asociado a un contrato con `isInternalStaff = true`) en una salida `EXIT_DISPENSATION` o `EXIT_EVENTUALITY`, exige `staffDispensation` en el DTO; si falta o es inválido, aborta toda la transacción con `InvalidDomainOperationException`.
     - `NursingTreatmentExecutionService.executeOrder` (Bloque 2) y `EventualityInventoryService.dispatchFromInventory` (Bloque 2): al ejecutar una orden o despachar medicamentos/insumos sobre una eventualidad cuyo `contract.isInternalStaff === true`, exigen el mismo bloque `staffDispensation`.

### 2.3. DTOs, Endpoints y Frontend (3A)

- **Backend:**
  - `StaffDispensationMetadataDto` (`src/inventory/dto/staff-dispensation-metadata.dto.ts`) con `@ApiProperty`, `@Transform(trim)` y `class-validator`.
  - `GET /inventory/staff-dispensations` (`@RequirePermissions('read:inventory')`) con paginación (`PaginationQueryDto` extendido en `FindStaffDispensationsDto`) para auditar entregas a personal interno por rango de fechas, `contractPersonId` o departamento.
  - `GET /users/authorizers` o reutilización de `GET /users` (con filtro activo) para seleccionar al autorizador en el formulario.
- **Frontend (`sirca-front-app`):**
  - `ContractCreationForm.tsx` & `ContractDetails.tsx`: switch/badge **"Contrato de Personal Interno SIRCA (Exento de facturación)"** (`isInternalStaff`), ocultando o fijando en `0` comisión/retención/facturación.
  - `ApsOperationsManager.tsx` & `OperativeActionModal.tsx`: badge verde/índigo `"Personal SIRCA"` junto al contrato del paciente.
  - `InventoryStockExitModal.tsx` (y formulario de aplicación/despacho de enfermería/eventualidad): cuando el receptor seleccionado o la eventualidad pertenece a un contrato `isInternalStaff === true`, despliega sección obligatoria con **Motivo clínico**, **Departamento**, **Cargo** y **Autorizador**.

---

## 3. Sub-bloque 3B: Pantalla TV de Cola de Pacientes (Sala de Espera)

### 3.1. Modelo de Datos y Migración

**Archivo:** `src/database/migrations/1794100000000-AddQueueDisplayColumnsAndPermission.ts`

1. **Columnas en `eventualities`:**
   - `queue_number` (`varchar(20) NULL`) — formato diario `A-001`, `A-002`, etc.
   - `called_at` (`timestamptz NULL`) — fecha/hora exacta en que el médico reclama/llama al paciente en sala de espera.
2. **Índices:**
   - `IDX_eventualities_queue_display` sobre `eventualities ("type", "status", "admission_date")` `WHERE "deleted_at" IS NULL`.
   - `IDX_eventualities_queue_daily_number` sobre `eventualities ("admission_date", "queue_number")` `WHERE "type" = 'APS' AND "queue_number" IS NOT NULL AND "deleted_at" IS NULL`.
3. **RBAC:**
   - Nuevo permiso: `'read:queue-display'` (`'Visualizar pantalla TV de cola de sala de espera sin PHI'`).
   - Nuevo rol: `'Pantalla Sala de Espera'` (`'Usuario kiosco de solo lectura para pantalla TV de sala de espera'`), con **únicamente** `'read:queue-display'` en `role_permissions`.
   - Asignación de `'read:queue-display'` también a los roles `'admin'`, `'Operador'` y `'Medico'`.

```mermaid
sequenceDiagram
    participant ADM as Admisión APS
    participant QSVC as EventualityQueueService
    participant DB as PostgreSQL
    participant BUS as EventEmitter2
    participant SSE as SSE Stream / Polling 5s
    participant TV as Pantalla TV (/dashboard/sala-espera)

    ADM->>QSVC: POST /eventualities/aps
    QSVC->>DB: pg_advisory_xact_lock('aps_queue:' + YYYYMMDD)
    QSVC->>DB: INSERT Eventuality (status=DOCTOR_QUEUE, queue_number='A-005', called_at=NULL)
    QSVC->>BUS: emit('aps.queue.updated')
    BUS-->>SSE: Push snapshot Cero-PHI
    SSE-->>TV: Actualiza lista "En Espera" (sin sonido)

    Note over TV: Médico presiona "Atender / Llamar"
    QSVC->>DB: UPDATE Eventuality SET doctor_id=..., called_at=NOW()
    QSVC->>BUS: emit('aps.queue.updated', { action: 'CALLED', queueNumber: 'A-005' })
    BUS-->>SSE: Push snapshot Cero-PHI
    SSE-->>TV: Mueve A-005 a "Llamando Ahora" + flash visual + timbre Web Audio
```

### 3.2. Reglas de Turno, Estado "En consulta" y Cero-PHI

1. **Generación de Turno Diario (`aps-queue-display.helper.ts` + `EventualityQueueService`):**
   - Al crear una eventualidad `APS` que entra en `DOCTOR_QUEUE` (o se aprueba desde `PENDING_APPROVAL` hacia `DOCTOR_QUEUE`), dentro de `@Transactional()` se adquiere `SELECT pg_advisory_xact_lock(hashtext('aps_queue:' || $1))` usando la fecha actual en `America/Caracas` (`YYYY-MM-DD`).
   - Se consulta el máximo sufijo numérico del día en `eventualities` (`type = 'APS'` y `created_at` / `admission_date` dentro del día Caracas `[startOfDay, endOfDay]`) y la función pura `formatNextQueueNumber(currentMax: number): string` retorna `A-${String(currentMax + 1).padStart(3, '0')}` (soporta >999 pasando a `A-1000`).
2. **Transición explícita en `claimPatient`:**
   - `EventualityQueueService.claimPatient(eventualityId, userId)` (extraído de `EventualitiesService` para reducir su tamaño):
     - Valida que el usuario tenga perfil `Doctor`, no sea `isMedicalAuditor`, y `canAttendAps !== false`.
     - Actualiza `eventuality.doctorId = user.doctorId` y `eventuality.calledAt = new Date()`.
     - Nota de compatibilidad de estados: `eventuality.status` permanece `DOCTOR_QUEUE` mientras el médico atiende en consulta (hasta que `saveApsConsultation` con `finalize: true` lo pasa a `WAITING_INVOICE` / `CLOSED`) para no romper consultas existentes de `DoctorDashboardManager`, **pero** la presencia de `calledAt !== null` (o `status === CLINIC_PROCESS && doctorId !== null`) representa inequívocamente el estado operativo **"En consulta / Llamado"** frente a **"En espera"** (`DOCTOR_QUEUE && calledAt === null`).
     - Post-commit (`registerPostCommitHook`), emite `aps.queue.updated` vía `EventEmitter2`.
3. **Privacidad Cero-PHI en `/eventualities/queue-display` y `/stream`:**
   - Helper puro `buildQueueDisplaySnapshot(rows, nowCaracas)` en `src/eventualities/helpers/aps-queue-display.helper.ts`:
     - `formatQueueShortName(fullName: string): string` — toma el primer nombre y la inicial del primer apellido en formato título (ej. `"MARÍA ALEJANDRA GONZÁLEZ PÉREZ"` → `"María G."`; si tiene una sola palabra → `"María"`).
     - `formatDoctorDisplayName(doctor)`: `"Dr(a). ${doctor.firstName.split(' ')[0]} ${doctor.lastName.split(' ')[0]}"`.
     - **Campos prohibidos en el DTO de respuesta:** prohibido incluir `personId`, `identityCard`, `contractCode`, `notes`, `reasonForConsultation`, `cie10`, `medicalReport`, `phone` o `email`.
   - Secciones retornadas por `QueueDisplaySnapshot`:
     - `serverTime`: ISO 8601.
     - `currentCalled`: eventualidades `APS` del día con `(status = 'DOCTOR_QUEUE' AND called_at IS NOT NULL) OR (status = 'CLINIC_PROCESS' AND doctor_id IS NOT NULL)` ordenadas por `called_at DESC NULLS LAST` (máx. 6 visibles en pantalla).
     - `nextUp`: primeros 3 pacientes en espera (`status = 'DOCTOR_QUEUE' AND called_at IS NULL`) ordenados por `admission_date ASC, created_at ASC`.
     - `waitingQueue`: siguientes pacientes en espera (posición 4 en adelante, hasta 12 visibles + `totalWaiting`).
     - `stats`: `{ waitingCount, inConsultationCount, attendedTodayCount }`.
4. **Sesión Persistente para Pantalla TV y Streaming SSE:**
   - **Backend Auth (`AuthService.login` & `AuthController.login`):**
     - Si el usuario autenticado posee **exclusivamente** el permiso `'read:queue-display'` (ej. rol `'Pantalla Sala de Espera'`), el JWT se firma con `expiresIn: '7d'` y la cookie `access_token` usa `maxAge: 7 * 24 * 60 * 60 * 1000` (el resto de usuarios mantiene `8h` estricto).
     - El endpoint `GET /auth/me` o `/api/auth/login` en frontend respeta el `sessionMaxAgeSeconds` devuelto para la cookie `sirca-session`.
   - **SSE sin buffering (`EventualityQueueController` + Proxy Next.js):**
     - `EventualityQueueController` (`@Controller('eventualities')`):
       - `GET /eventualities/queue-display` (`@RequirePermissions('read:queue-display')`) → retorna snapshot inmediato JSON.
       - `GET /eventualities/queue-display/stream` (`@RequirePermissions('read:queue-display')`) → `@Sse()` de NestJS emitiendo snapshot inicial + cada evento `'aps.queue.updated'` + heartbeat `keepalive` cada 25s.
     - En `sirca-front-app`, Route Handler `app/api/queue-display/stream/route.ts` hace streaming directo `fetch(${API_BASE_URL}/eventualities/queue-display/stream)` reenviando la cookie `access_token` con `Cache-Control: no-cache, no-transform` y `X-Accel-Buffering: no` para evitar buffering en rewrites.

### 3.3. Cambios Frontend (3B)

1. **Nueva ruta `/dashboard/sala-espera` (`app/dashboard/sala-espera/page.tsx` + `components/dashboard/queue/WaitingRoomTvDisplay.tsx` + `hooks/useQueueDisplay.ts`):**
   - Protegida con `PagePermissionGuard` (`permission="read:queue-display"`).
   - Modo TV Fullscreen dedicado (oculta Sidebar/Navbar mediante modo fullscreen CSS / layout limpio + botón `Pantalla Completa`, indicador de conexión en vivo `SSE En Vivo` / `Polling 5s`, reloj digital en `America/Caracas`).
   - Alto contraste (fondo `#0b1912` verde clínico profundo, tarjetas blanco/esmeralda con tipografía `text-4xl` a `text-8xl` legible a 5+ metros).
   - **Aviso sonoro opcional:** botón **Sonido ON/OFF** (persistido en `localStorage`), sintetiza un timbre doble armónico agradable con `AudioContext` (Web Audio API, sin archivos externos) cada vez que un nuevo `queueNumber` aparece o cambia su `calledAt` en `currentCalled`, acompañado de resaltado visual pulsante durante 8 segundos.
   - Si el `EventSource` falla o se cierra, activa automáticamente polling cada **5 segundos** contra `GET /eventualities/queue-display` y reintenta reconexión SSE exponencial.
   - Enlace en `Sidebar.tsx` bajo Operatividad: *"Pantalla Sala de Espera"* (`href: '/dashboard/sala-espera'`, `permission: 'read:queue-display'`).
2. **Actualización de `ApsOperationsManager.tsx` y `DoctorDashboardManager.tsx`:**
   - **Auto-refresco automático cada 10s** en ambos componentes (pausado automáticamente si `document.visibilityState !== 'visible'` o si hay un modal abierto, con toggle manual *"Auto-actualización"* e indicador de última actualización).
   - Mostrar badge prominente de turno `queueNumber` (ej. `A-001`) en cada fila.
   - En `ApsOperationsManager.tsx`: `getStatusBadge` y `kpiStats` evalúan `calledAt` además de `doctorId`:
     - `DOCTOR_QUEUE && !calledAt` → **`En Cola Médica`** (ámbar).
     - `(DOCTOR_QUEUE && calledAt) || (CLINIC_PROCESS && doctorId)` → **`En Consulta`** (azul cian).
   - En `DoctorDashboardManager.tsx`: resaltar pacientes con `calledAt != null` con badge **`En Consulta`** y botón *"Continuar Atención"* vs *"Llamar y Atender"* cuando `calledAt == null`.

---

## 4. Sub-bloque 3C y 3D: Consultas vía WhatsApp + Reparto Justo (Fairness)

### 4.1. Modelo de Datos y Migración

**Archivo:** `src/database/migrations/1794200000000-AddConsultationFairnessColumnsAndSettings.ts`

1. **Columnas en `eventualities`:**
   - `booking_pool` (`varchar(20) NULL`) — `'RESERVED' | 'GENERAL'`
   - `priority_tier` (`varchar(20) NULL`) — `'LOW' | 'MEDIUM' | 'HIGH'`
   - `booking_channel` (`varchar(20) NULL`) — `'WHATSAPP' | 'BACKOFFICE'`
   - `fairness_override_reason` (`text NULL`)
   - `is_medical_follow_up` (`boolean NOT NULL DEFAULT false`)
2. **Constraints `CHECK`:**
   - `CHK_eventualities_booking_pool`: `"booking_pool" IS NULL OR "booking_pool" IN ('RESERVED', 'GENERAL')`
   - `CHK_eventualities_priority_tier`: `"priority_tier" IS NULL OR "priority_tier" IN ('LOW', 'MEDIUM', 'HIGH')`
   - `CHK_eventualities_booking_channel`: `"booking_channel" IS NULL OR "booking_channel" IN ('WHATSAPP', 'BACKOFFICE')`
3. **Índices compuestos:**
   - `IDX_eventualities_fairness_cp` sobre `eventualities ("contract_person_id", "type", "status", "is_medical_follow_up", "created_at")` `WHERE "type" = 'CONSULTATION' AND "deleted_at" IS NULL`
   - `IDX_eventualities_fairness_doctor_slot` sobre `eventualities ("doctor_id", "admission_date", "booking_pool")` `WHERE "type" = 'CONSULTATION' AND "deleted_at" IS NULL`
4. **RBAC:**
   - Nuevo permiso: `'consultations:override-fairness'` (`'Omitir reglas de reparto justo al agendar consultas desde backoffice con motivo obligatorio'`), asignado al rol `'admin'` y `'Operador'`. Nunca asignado a `'Medico Consultas'` ni usado desde WhatsApp.
5. **Seeds en `system_settings`:**
   | Key | Valor Default | Descripción |
   | :--- | :--- | :--- |
   | `CONSULTATION_FAIRNESS_ENABLED` | `'true'` | Habilita o deshabilita el motor de reparto justo de consultas |
   | `CONSULTATION_FAIRNESS_WINDOW_DAYS` | `'90'` | Ventana móvil en días para contar consultas auto-solicitadas por afiliado |
   | `CONSULTATION_FAIRNESS_LOW_MAX_COUNT` | `'1'` | Máximo de consultas en ventana para pertenecer al nivel LOW (0–1) |
   | `CONSULTATION_FAIRNESS_MEDIUM_MAX_COUNT` | `'3'` | Máximo de consultas en ventana para pertenecer al nivel MEDIUM (2–3); 4+ es HIGH |
   | `CONSULTATION_FAIRNESS_HORIZON_LOW_DAYS` | `'30'` | Días máximos de anticipación para agendar (nivel LOW) |
   | `CONSULTATION_FAIRNESS_HORIZON_MEDIUM_DAYS` | `'14'` | Días máximos de anticipación para agendar (nivel MEDIUM) |
   | `CONSULTATION_FAIRNESS_HORIZON_HIGH_DAYS` | `'7'` | Días máximos de anticipación para agendar (nivel HIGH) |
   | `CONSULTATION_FAIRNESS_MONTHLY_CAP` | `'2'` | Tope duro de consultas auto-solicitadas por mes calendario |
   | `CONSULTATION_FAIRNESS_MAX_ACTIVE_FUTURE` | `'1'` | Máximo de consultas futuras activas (SCHEDULED) simultáneas |
   | `CONSULTATION_FAIRNESS_RESERVED_PCT` | `'40'` | Porcentaje de cupos diarios reservados para nivel LOW |
   | `CONSULTATION_FAIRNESS_RELEASE_HOURS` | `'48'` | Horas antes del turno en que los cupos RESERVED se liberan a GENERAL |

### 4.2. Algoritmo de Reparto Justo (Fairness)

```mermaid
flowchart TD
    START["Solicitud CONSULTATION\n(contractPersonId, doctorId, scheduledAt, channel)"] --> FUP{"¿Es control médico?\n(parentEventualityId o\nserviceRequestIds o isMedicalFollowUp)"}
    FUP -->|Sí| EXEMPT["Exento de conteo, horizonte y tope\n(bookingPool = GENERAL)"]
    FUP -->|No| OVR{"¿channel = BACKOFFICE\n&& overrideFairness = true?"}
    OVR -->|Sí| PERM{"¿Tiene permiso\nconsultations:override-fairness\ny reason >= 10 chars?"}
    PERM -->|No| ERR403["403/400 Error de permiso o motivo"]
    PERM -->|Sí| PASS["Registra fairnessOverrideReason\ny agenda con lock"]
    OVR -->|No| HIST["Contar consultas en 90d, mes actual\ny futuras activas (no CANCELLED/REJECTED)"]
    HIST --> CAPS{"¿Supera tope mensual (2)\no futura activa (1)?"}
    CAPS -->|Sí| BLOCK_CAP["Rechazar + retornar nextOpeningDate"]
    CAPS -->|No| TIER["Calcular Tier:\n0-1 LOW (30d) · 2-3 MEDIUM (14d) · 4+ HIGH (7d)"]
    TIER --> HOR{"¿scheduledAt <= now + horizonDays?"}
    HOR -->|No| BLOCK_HOR["Fuera de horizonte + retornar nextOpeningDate"]
    HOR -->|Sí| POOL{"¿Slot en 40% RESERVED\ny faltan >= 48h?"}
    POOL -->|Sí y Tier != LOW| BLOCK_POOL["Cupo reservado para prioridad baja\n+ retornar nextOpeningDate"]
    POOL -->|Sí y Tier == LOW| LOCK["pg_advisory_xact_lock -> bookingPool = RESERVED"]
    POOL -->|No / <48h liberado| LOCK_G["pg_advisory_xact_lock -> bookingPool = GENERAL"]
```

**Invariantes exactas (implementadas en helper puro `src/eventualities/helpers/appointment-fairness.helper.ts`):**
1. **Alcance del conteo:** Se evalúa por `ContractPerson` (`contractPersonId`) filtrando únicamente registros en `eventualities` con `type = 'CONSULTATION'`, `is_medical_follow_up = false`, `status NOT IN ('CANCELLED', 'REJECTED')`.
2. **Ventana móvil (90 días):** Cuenta citas cuya fecha (`admissionDate`) esté dentro de `[now - windowDays, now]` más citas futuras activas dentro de la ventana.
3. **Clasificación de nivel (`PriorityTier`):**
   - `0 <= count90d <= lowMaxCount (1)` → `PriorityTier.LOW` (🟢), horizonte `30` días.
   - `lowMaxCount < count90d <= mediumMaxCount (3)` → `PriorityTier.MEDIUM` (🟡), horizonte `14` días.
   - `count90d > mediumMaxCount (4+)` → `PriorityTier.HIGH` (🔴), horizonte `7` días.
4. **Topes duros:**
   - **Mensual:** Cantidad de consultas auto-solicitadas con `admissionDate` en el mismo mes calendario `America/Caracas` de la fecha solicitada (o mes actual) `< monthlyCap (2)`. Si alcanza el tope, `nextOpeningDate` es el primer día del mes siguiente (o primera fecha disponible cuando baje el conteo).
   - **Futura activa:** Cantidad de consultas auto-solicitadas con `status = 'SCHEDULED'` y `admissionDate > now` debe ser `< maxActiveFuture (1)`. Si ya tiene 1 futura activa, no puede agendar otra hasta que esa cita pase o sea atendida/cancelada (`nextOpeningDate` = día siguiente a la cita futura activa).
5. **Cupos Reservados (40%) y Liberación (<48h):**
   - Dado el total de slots habilitados del día `N` para el médico (considerando `maxDailyConsultations` si es menor que los slots de horario), el número de cupos reservados es `reservedCount = N > 1 ? Math.ceil(N * reservedPct / 100) : 0`.
   - De forma determinística, los últimos `reservedCount` slots habilitados del día (o distribuidos uniformemente al final de la jornada) se etiquetan como bloque `RESERVED` cuando la diferencia `(slotStart - now)` en horas es `>= releaseHours (48)`.
   - Cuando `(slotStart - now) < 48h`, cualquier slot `RESERVED` libre pasa automáticamente a `GENERAL` y es visible/agendable para `MEDIUM` y `HIGH`.
   - Un paciente `LOW` puede tomar cupos `GENERAL` o `RESERVED`; si toma un cupo marcado `RESERVED` a `>= 48h`, persiste `bookingPool = 'RESERVED'`; en cualquier otro caso persiste `bookingPool = 'GENERAL'`.
6. **Sin penalización por no-show y sin lista de espera:**
   - Si una cita anterior quedó `SCHEDULED` pasada sin atender o `CANCELLED`, **no** aplica penalización adicional ni suspensión.
   - Si no existen cupos elegibles dentro del horizonte permitido del paciente, los endpoints retornan `eligibleSlotsCount: 0` y `nextOpeningDate` (fecha ISO `YYYY-MM-DD` del primer día futuro donde abre horizonte, baja tope o se libera pool).
7. **Concurrencia y Override:**
   - En `ConsultationFairnessService.validateAndPrepareBooking(em, input)`, siempre dentro de `@Transactional()`, se ejecuta `SELECT pg_advisory_xact_lock(hashtext($1))` con clave `${doctorId}:${dateStrCaracas}` **antes** de re-leer las citas del médico/paciente, garantizando serialización por médico+día frente a reservas simultáneas por WhatsApp y Backoffice.
   - Si `bookingChannel === BookingChannel.WHATSAPP` y `overrideFairness === true`, se rechaza incondicionalmente (`InvalidDomainOperationException`), porque el override es exclusivo de Backoffice con permiso `consultations:override-fairness` y `fairnessOverrideReason` obligatorio (mínimo 10 caracteres).

### 4.3. Servicios, Controladores y Endpoints (3C)

Para respetar estrictamente los límites de `AGENTS.md` (`EventualityConsultationService` tiene 295L y 4 dependencias en base + `ServiceFrequencyService` en Bloque 1 = 5 dependencias), se segrega su ciclo de vida y se aísla la lógica de Fairness:
- **Helper puro:** `src/eventualities/helpers/appointment-fairness.helper.ts` (≤ 220 líneas, 100% puro).
- **Servicio Fairness:** `src/eventualities/services/consultation-fairness.service.ts` (≤ 230 líneas, 4 dependencias: `DataSource`, `SystemSettingsService`, `DoctorScheduleService`, `UsersRepository`/permiso). Expone también `getDefaultServicePriceFactor()` leyendo `DEFAULT_SERVICE_PRICE_FACTOR`.
- **Sub-servicio Lifecycle extraído:** `src/eventualities/services/eventuality-consultation-lifecycle.service.ts` (≤ 160 líneas, 3 dependencias: `DataSource`, `CoveragePeriodService`, `DoctorScheduleService`) asume `rescheduleConsultation`, `cancelConsultation`, `getDoctorConsultationsCalendar` y `assertNotAuditor`, reduciendo `EventualityConsultationService` de 295L a **≤ 190 líneas**.
- **Controlador segregado Fairness:** `src/eventualities/controllers/eventuality-consultation-fairness.controller.ts` (`@Controller('eventualities')`, ≤ 120 líneas):
  - `GET /eventualities/consultations/fairness-status?contractPersonId=...` (`@RequirePermissions('create:eventualities', 'attend:aps', 'attend:consultations')`)
  - `GET /eventualities/consultations/availability?doctorId=...&contractPersonId=...&startDate=...&endDate=...&isMedicalFollowUp=...` (`@RequirePermissions('create:eventualities', 'attend:aps', 'attend:consultations')`)
- **Integración en `EventualityConsultationService.scheduleConsultation`:**
  - Mantiene **exactamente 5 dependencias** en constructor (`DataSource`, `CoveragePeriodService`, `DoctorScheduleService`, `ServiceFrequencyService`, `ConsultationFairnessService`) obteniendo `DEFAULT_SERVICE_PRICE_FACTOR` vía `consultationFairnessService.getDefaultServicePriceFactor()`.
  - `EventualityConsultationController` (≤ 90 líneas) delega `scheduleConsultation` a `EventualityConsultationService` y `reschedule` / `cancel` / `calendar` a `EventualityConsultationLifecycleService`.
  - Delega validación/lock/clasificación a `consultationFairnessService.acquireLockAndEvaluate(...)` antes de generar el `claimNumber` y guardar la `Eventuality` con `bookingPool`, `priorityTier`, `bookingChannel`, `fairnessOverrideReason`, `isMedicalFollowUp`.
- **DTO (`schedule-consultation.dto.ts`):**
  - Añade `bookingChannel?: BookingChannel`, `isMedicalFollowUp?: boolean`, `overrideFairness?: boolean`, `fairnessOverrideReason?: string` con decoradores `@ApiPropertyOptional` y `@Transform(trim)`.

### 4.4. Chatbot WhatsApp + Meta Flow (3D)

```mermaid
sequenceDiagram
    participant PAC as Afiliado (WhatsApp)
    participant CHAT as ChatbotService
    participant META as MetaFlowService
    participant HAN as Consultation Flow Handlers
    participant FAIR as ConsultationFairnessService
    participant CONS as EventualityConsultationService

    PAC->>CHAT: "Hola"
    CHAT-->>PAC: Menú Helena: [Ver planes, Pagar mi Plan, Agendar Consulta]
    PAC->>CHAT: Click "agendar_consulta"
    CHAT->>PAC: Envía Meta Flow (META_CONSULTATION_FLOW_ID)
    PAC->>META: SCREEN_CONSULTATION_IDENTIFICATION (doc_type, doc_number)
    META->>HAN: FetchConsultationAffiliatesHandler
    HAN->>FAIR: Evaluar estado fairness de afiliados activos
    HAN-->>META: SCREEN_CONSULTATION_BENEFICIARY (afiliados + tier/capacidad)
    PAC->>META: Selecciona beneficiario + especialidad
    META->>HAN: FetchConsultationDoctorsHandler
    HAN-->>META: SCREEN_CONSULTATION_DOCTOR_DATE (médicos habilitados)
    PAC->>META: Selecciona médico + fecha
    META->>HAN: FetchConsultationSlotsHandler (usa Fairness + 40% <48h)
    HAN-->>META: SCREEN_CONSULTATION_SLOT_CONFIRM (slots elegibles o nextOpeningDate)
    PAC->>META: Envía complete (nfm_reply)
    META->>CHAT: ChatbotConsultationService.completeConsultationFlow()
    CHAT->>CONS: scheduleConsultation(bookingChannel = WHATSAPP)
    CONS-->>CHAT: Eventuality creada (claimNumber)
    CHAT-->>PAC: Confirmación WhatsApp (Nro cita, médico, fecha/hora, consultorio)
```

1. **Configuración (`src/config/configurations.ts`):**
   - Agregar `consultationFlowId: process.env.META_CONSULTATION_FLOW_ID` bajo `meta`.
   - En `MetaWhatsappService` (actualmente 337L `CRÍTICO` > 300L), extraer la construcción de payloads interactivos/Flow al helper puro `src/chatbot/helpers/whatsapp-flow-payload.helper.ts` para parametrizar `sendFlowMessage(to, text, options?: { flowId?: string; headerText?: string; ctaText?: string; flowAction?: 'navigate' | 'data_exchange'; screen?: string })` reduciendo (o sin ampliar) el tamaño de `meta-whatsapp.service.ts` y manteniendo compatibilidad total con el flujo de pagos (`META_FLOW_ID`).
2. **Menú y Estados (`src/chatbot/`):**
   - `ChatbotService.handleGreeting`: agregar 3er botón `{ type: 'reply', reply: { id: 'agendar_consulta', title: 'Agendar Consulta 🩺' } }` (WhatsApp permite hasta 3 botones interactivos).
   - `Steps` (`steps.enum.ts`): agregar `AWAITING_CONSULTATION_FLOW_INTERACTION = 'AWAITING_CONSULTATION_FLOW_INTERACTION'`.
   - `UserState` (`userState.interface.ts`): agregar `flow_type?: 'PAYMENT' | 'CONSULTATION'`, `consultation_flow_message_id?: string`.
   - Al recibir `nfm_reply` en `ChatbotService.handleFlowCompletion`: diferenciar por `state.flow_type === 'CONSULTATION'` (o presencia de `flowData.flow_kind === 'consultation'` en el payload terminal del Flow, para soportar inicios sin estado previo en Redis!) y delegar a `ChatbotConsultationService.completeConsultationFromFlow(fromNumber, flowData)`.
3. **Meta Flow JSON (`src/chatbot/flow/consultation-flow.json`):**
   - Versión `7.3`, `data_api_version: "3.0"`.
   - Pantallas:
     - `SCREEN_CONSULTATION_IDENTIFICATION`: `doc_type` (`V`, `E`), `doc_number` → `data_exchange` (`action: 'fetch_consultation_affiliates'`).
     - `SCREEN_CONSULTATION_BENEFICIARY`: lista `RadioButtonsGroup` de afiliados elegibles del contrato (mostrando nombre, plan y disponibilidad Fairness; si el contrato está `SUSPENDED` o `INACTIVE` informa el motivo), más filtro opcional de especialidad → `data_exchange` (`action: 'fetch_consultation_doctors'`).
     - `SCREEN_CONSULTATION_DOCTOR_DATE`: selector de médico (`canScheduleConsultations = true`, `!isMedicalAuditor`, `isActive = true`) y selector de fecha (`DatePicker` dentro del horizonte del tier del paciente) → `data_exchange` (`action: 'fetch_consultation_slots'`).
     - `SCREEN_CONSULTATION_SLOT_CONFIRM` (`terminal: true`): lista de horas disponibles (filtradas por Fairness y pool) + campo opcional `notes`; si no hay cupos ese día muestra aviso claro con `next_opening_date` y permite regresar a cambiar fecha/médico; al confirmar dispara `complete` con `{ flow_kind: 'consultation', contract_person_id, person_id, doctor_id, slot_iso, notes }`.
4. **Flow Handlers segregados (`src/chatbot/steps/flowHandlersImp/`):**
   - `fetchConsultationAffiliates.handler.ts` (≤ 120L): busca titular/afiliados activos por documento; excluye contratos `INACTIVE`/`SUSPENDED` (salvo contratos `isInternalStaff` activos si usan WhatsApp, o contratos `ACTIVE` con saldo > 0); adjunta resumen Fairness de cada afiliado.
   - `fetchConsultationDoctors.handler.ts` (≤ 100L): lista médicos activos agendables con servicio/especialidad compatible con cobertura del afiliado.
   - `fetchConsultationSlots.handler.ts` (≤ 110L): invoca `ConsultationFairnessService.getEligibleAvailability(...)` y retorna slots disponibles para ese afiliado + `nextOpeningDate`.
   - `ChatbotConsultationService` (`src/chatbot/services/chatbot-consultation.service.ts`, ≤ 140L): procesa el `nfm_reply`, invoca `EventualityConsultationService.scheduleConsultation({ ..., bookingChannel: BookingChannel.WHATSAPP })`, limpia estado en Redis y envía mensaje de confirmación (o mensaje amigable con `nextOpeningDate` si ocurrió condición de carrera en el último cupo).

### 4.5. Cambios Frontend Backoffice (3C)

1. **Modal/Vista de Agendamiento de Consultas (`ScheduleConsultationModal` / `DoctorConsultationsCalendarView`):**
   - Al seleccionar `contractPersonId`, consulta `GET /eventualities/consultations/fairness-status`.
   - Muestra tarjeta informativa con badge de prioridad (🟢 Baja 0–1 / 🟡 Media 2–3 / 🔴 Alta 4+), consultas en últimos 90 días, consultas del mes (`X/2`), cita futura activa (`X/1`) y horizonte permitido.
   - Al elegir médico, consulta `GET /eventualities/consultations/availability` mostrando slots `GENERAL`, `RESERVED` (solo habilitados para 🟢 o con badge `"Reservado <48h"`), y banner con `nextOpeningDate` si no hay cupos elegibles.
   - Si el usuario tiene permiso `consultations:override-fairness` (`usePermissions().can('consultations:override-fairness')`), muestra opción **"Omitir reglas de reparto justo (Override)"** con campo obligatorio `Motivo de excepción` (≥10 caracteres).
2. **Panel de Configuración (`/dashboard/configuracion`):**
   - Sección dedicada **"Reparto Justo de Consultas (Fairness)"** leyendo/editando las 11 llaves `CONSULTATION_FAIRNESS_*` en `system-settings`.

---

## 5. Cumplimiento de Estándares (`AGENTS.md`) y Estrategia de Pruebas (TDD)

| Componente Nuevo / Editado | Límite `AGENTS.md` | Estrategia de Cumplimiento |
| :--- | :--- | :--- |
| `EventualityQueueService` | ≤ 200L (duro 300L) | Extraído de `EventualitiesService` (no se agregan líneas al archivo de 2529L) |
| `EventualityQueueController` | ≤ 150L (duro 250L) | Controlador segregado bajo `@Controller('eventualities')` |
| `ConsultationFairnessService` | ≤ 230L (duro 300L) | ≤ 4 dependencias en constructor; lógica matemática en helper puro |
| `EventualityConsultationLifecycleService` | ≤ 160L (duro 300L) | Extrae `reschedule`/`cancel`/`calendar` de `EventualityConsultationService` (3 deps) |
| `EventualityConsultationFairnessController` | ≤ 150L (duro 250L) | Controlador segregado bajo `@Controller('eventualities')` |
| `EventualityConsultationService` | ≤ 190L (actual 295L) | Reduce tamaño tras extraer lifecycle y mantiene exactamente 5 deps en constructor |
| `MetaWhatsappService` | ≤ 300L (actual 337L) | Extrae payload builders a `whatsapp-flow-payload.helper.ts` (cero crecimiento de God Class) |
| `StaffDispensationService` | ≤ 200L (duro 300L) | Servicio enfocado únicamente en validar/persistir metadatos internos |
| `ChatbotConsultationService` & Handlers | ≤ 200L cada uno | Handlers separados en `flowHandlersImp/` y lógica en servicio dedicado |

- **Cero PHI / PII:** `GET /eventualities/queue-display` y `/stream` nunca exponen cédula, diagnóstico, historia clínica ni notas; en logs solo se registran IDs (`eventualityId`, `contractId`, `contractPersonId`, `doctorId`, `requestId`).
- **Transacciones y Concurrencia:** Todo flujo de escritura multi-tabla usa `@Transactional()` + `resolveQueryRunner`, eventos emitidos vía `registerPostCommitHook`, y `pg_advisory_xact_lock` tanto para numeración diaria de cola APS como para reserva de cupos Fairness.
- **TDD (Red → Green):**
  - `staff-contract.helper.spec.ts` y `staff-dispensation.helper.spec.ts`: cobertura de exclusiones y validación estricta de metadatos.
  - `aps-queue-display.helper.spec.ts`: formato `A-001..A-1000`, enmascaramiento Cero-PHI (`formatQueueShortName`), clasificación `WAITING` vs `CALLED_IN_CONSULTATION`.
  - `appointment-fairness.helper.spec.ts`: todos los límites de tiers (0, 1, 2, 3, 4), horizontes (30/14/7d), tope mensual (2), futura activa (1), pool 40% y liberación exacta a 47h59m vs 48h00m, exención de controles médicos, cálculo de `nextOpeningDate` y rechazo de override en WhatsApp.
  - `whatsapp-flow-payload.helper.spec.ts`: construcción pura de payloads interactivos/Flow (`META_FLOW_ID` y `META_CONSULTATION_FLOW_ID`).
  - Specs de servicios/controladores en Vitest (`consultation-fairness.service.spec.ts`, `eventuality-consultation-lifecycle.service.spec.ts`, `eventuality-queue.service.spec.ts`, `staff-dispensation.service.spec.ts`, `chatbot-consultation.service.spec.ts`, actualización de `generate-monthly-invoices.cron.spec.ts`, `contract-suspension.cron.spec.ts`, `chatbot.service.spec.ts`, `meta-flow.service.spec.ts`).
