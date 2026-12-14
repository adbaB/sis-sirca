# Especificación de Diseño — Actualizaciones del Flujo Clínico APS (Cola FIFO, Interconsultas Multi-Informe, Catálogo en Derivaciones, Dictado por Voz IA y Rediseño de Récipe)

- **Fecha:** 2026-12-08
- **Estado:** Especificación Formal para Revisión y Aprobación
- **Rama / Worktrees:** `aps_patient_flow_updates`
  - **Backend (`sis-sirca`):** `src/eventualities/`, `src/nursing/`, `src/database/migrations/`
  - **Frontend (`sirca-front-app`):** `components/dashboard/medical/`, `components/dashboard/operations/`, `components/dashboard/inventory/`, `hooks/`, `lib/`
- **Referencias Normativas:** [`AGENTS.md`](../../../AGENTS.md), [`GLOSSARY.md`](../../../GLOSSARY.md)

> **Nota técnica crítica del repositorio:** `@nestjs/swagger` **NO** está instalado en `sis-sirca/package.json`. Por estándar del proyecto, ningún DTO nuevo o modificado utilizará decoradores de Swagger; se emplearán JSDoc junto con `class-validator` y `class-transformer`.

---

## 1. Contexto, Objetivos y Arquitectura General

Esta especificación define cinco mejoras integradas de extremo a extremo sobre el flujo de **Atención Primaria de Salud (APS)** en **SIS-SIRCA**, abarcando sala de espera, panel médico, interconsultas dentro de la misma eventualidad, órdenes de servicio vinculadas al catálogo clínico, dictado clínico asistido por IA y rediseño del récipe médico:

1. **Sala de Espera en Vivo + Orden Estricto FIFO en Panel Médico:**
   - Corregir el fallo donde al pulsar **«Llamar y Atender»** sobre un paciente ya pre-asignado al médico desde admisión (`evt.doctorId === doctorId`), no se invocaba `POST /eventualities/:id/claim-patient`, dejando `calledAt = NULL` y al paciente estancado en **«Prepárese»** dentro de `/dashboard/sala-espera`.
   - Imponer orden estricto **FIFO** (orden de llegada efectivo) tanto en backend (`pg_advisory_xact_lock`) como en frontend para impedir saltarse pacientes en espera, incorporando la acción controlada **«No se presentó / Posponer»** (`POST /eventualities/:id/postpone-queue`) sobre el primer turno disponible.
2. **Interconsultas en la Misma Eventualidad APS + Multi-Informe y Egreso:**
   - Permitir que el médico APS inicial solicite una **Interconsulta** eligiendo obligatoriamente al **Médico Destino** y escribiendo la **Razón** de la interconsulta, manteniendo abierta la misma eventualidad (`CLINIC_PROCESS` cuando existen interconsultas pendientes) y conservando intacto el informe inicial en `eventuality_medical_reports`.
   - Habilitar una pestaña dedicada **«Interconsultas»** en el Panel Médico donde el médico destino atiende la interconsulta, redacta su propio informe (con dictado por voz), agrega medicamentos de récipe/enfermería y solicita estudios adicionales sin sobrescribir lo registrado por el primer médico, emitiendo finalmente el **Informe de Egreso** que transiciona la eventualidad a `WAITING_INVOICE`.
3. **Estudios y Derivaciones Asociados al Catálogo de la Clínica + Pendientes en Operaciones:**
   - Eliminar el modo texto libre y ocultar los badges de cobertura/carencia/exclusión en la vista clínica del médico (`ApsServiceOrdersTab.tsx`), exigiendo que toda orden (`LABORATORY`, `IMAGING`, `SPECIAL_STUDY`, `CONSULTATION`, `HOSPITALIZATION`) seleccione un servicio real del catálogo de la clínica (`MedicalService`).
   - Visibilizar de forma directa las **Solicitudes Pendientes** dentro de Operaciones (`ApsOperationsManager.tsx`), donde el personal administrativo sí visualiza cobertura, carencia, exclusión o fuera de plan al asignar/derivar cada solicitud y puede descargar el PDF oficial de **Órdenes de Servicio**.
4. **Dictado por Audio / Voz + Estructuración Clínica con IA (Cero-PHI, sin Récipe):**
   - Incorporar dictado por voz en tiempo real en `ApsEvaluationTab.tsx` (barra continua de dictado + micrófono rápido por campo mediante Web Speech API) conectado a un endpoint seguro de estructuración clínica con IA vía OpenRouter (`POST /eventualities/clinical-dictation/structure`) que organiza Motivo de Consulta, Signos Vitales, Enfermedad Actual, Examen Físico y Conducta Médica/Resumen, excluyendo explícitamente el Récipe Médico.
5. **Rediseño del Récipe Médico Uno-por-Uno + Enfermería SIRCA Bloqueada:**
   - Reemplazar la edición inline masiva por un flujo **uno-por-uno** con formulario superior y botón explícito **«Guardar Medicamento»** que valida, agrega/actualiza en la lista guardada y auto-persiste el borrador en backend.
   - Filtrar el selector de inventario exclusivamente a **`MEDICAMENTO`** (excluyendo `MATERIAL_MEDICO`) y ocultar todo indicador de stock (`hideStock={true}`).
   - Para la modalidad **Enfermería SIRCA** (`NURSING_ORDER`), exigir selección obligatoria desde el catálogo de medicamentos (sin texto libre), bloquear como solo lectura **Nombre y Concentración**, **Presentación** y **Vía**, y mantener editables **Dosis**, **Frecuencia**, **Duración**, **Indicación adicional** y **Cantidad solicitada** (sin mostrar stock).

```mermaid
flowchart TD
    subgraph B1 ["1. Sala de Espera y Orden FIFO"]
        DOC["Panel Medico (DoctorDashboardManager)"] -->|"Llamar y Atender (si !calledAt o distinto medico)"| CLAIM["POST /eventualities/:id/claim-patient\n(pg_advisory_xact_lock + validacion FIFO)"]
        DOC -->|"No se presento / Posponer (#1)"| POSTP["POST /eventualities/:id/postpone-queue\n(queue_sort_at = NOW)"]
        CLAIM -->|aps.queue.updated| SSE["SSE / Polling Sala de Espera"]
        POSTP -->|aps.queue.updated| SSE
        SSE --> TV["WaitingRoomTvDisplay\n(Pasa de Preparese a Llamando Ahora)"]
    end

    subgraph B2 ["2. Interconsultas Multi-Informe en Misma Eventualidad"]
        ORD["ApsServiceOrdersTab\n(Interconsulta + Medico Destino + Razon)"] -->|Finaliza APS inicial| STATE["Eventuality -> CLINIC_PROCESS\n(conserva medicalReport inicial)"]
        STATE --> INTER["EventualityInterconsultation (PENDING)"]
        INTER --> TAB_IC["Panel Medico: Tab Interconsultas"]
        TAB_IC -->|"Atender Interconsulta"| WS_IC["ApsConsultationWorkspace?interconsultationId=..."]
        WS_IC -->|"PUT /eventualities/:id/interconsultations/:icId"| SAVE_IC["Guarda Informe Egreso + Tratamientos propios\n+ Orden Enfermeria adicional + Cierre WAITING_INVOICE"]
    end

    subgraph B3 ["3. Catalogo Clinico y Operaciones"]
        ORD -->|"Solo MedicalService activo (sin texto libre ni badges)"| SR["EventualityServiceRequest (PENDING)"]
        SR --> OPS["ApsOperationsManager: Tab Solicitudes Pendientes\n(excluye interconsultas internas)"]
        OPS -->|"Clic en pendiente"| DER["PendingServiceRequestsSection + BeneficiaryServiceSelector\n(Muestra Cubierto / Carencia / Excluido / Fuera de plan)"]
    end

    subgraph B4 ["4. Dictado por Voz IA (sin Recipe)"]
        MIC["ApsVoiceDictationBar / Mic por campo\n(Web Speech API)"] -->|"POST /clinical-dictation/structure"| AI["ClinicalDictationService\n(OpenRouter JSON · Cero-PHI en logs)"]
        AI --> PREV["Vista previa seleccionable por campo\n(Motivo, Signos, Enf. Actual, Ex. Fisico, Conducta)"]
    end

    subgraph B5 ["5. Recipe Uno-por-Uno y Enfermeria Bloqueada"]
        RX["ApsPrescriptionTab\n(Guardar Medicamento -> Auto-borrador)"] -->|"productType = MEDICAMENTO\nhideStock = true"| PICK["InventoryVariantPicker"]
        RX -->|"Modalidad Enfermeria SIRCA"| LOCK["Bloquea Nombre, Presentacion, Via\nSolo lectura desde catalogo"]
    end
```

---

## 2. Modelo de Datos y Migración Exacta (PostgreSQL & TypeORM)

### 2.1. Migración `1794600000000-AddApsFlowFifoAndInterconsultations.ts`

- **Archivo:** `src/database/migrations/1794600000000-AddApsFlowFifoAndInterconsultations.ts`
- **Clase:** `AddApsFlowFifoAndInterconsultations1794600000000` (estrictamente posterior a `1794500000000-AddVariantUsageMeasureColumns.ts`).
- **Cambios en `up` (100% idempotente):**
  1. **Columnas e índice FIFO en `eventualities`:**
     - `queue_sort_at` (`TIMESTAMPTZ NULL`) — marca temporal efectiva para el ordenamiento en cola FIFO (`NULL` equivale a `COALESCE(admission_date, created_at)`; al posponer por inasistencia temporal se actualiza a `NOW()`).
     - `postpone_count` (`INTEGER NOT NULL DEFAULT 0`) — contador de veces que el paciente fue pospuesto en cola.
     - Constraint `CHK_eventualities_postpone_count`: `CHECK ("postpone_count" >= 0)`.
     - Índice parcial `IDX_eventualities_queue_fifo` sobre `eventualities ("type", "status", "called_at", "queue_sort_at", "admission_date")` `WHERE "type" = 'APS' AND "status" = 'DOCTOR_QUEUE' AND "deleted_at" IS NULL`.
  2. **Nueva tabla `eventuality_interconsultations`:**
     - `id` (`uuid PRIMARY KEY DEFAULT uuid_generate_v4()`)
     - `eventuality_id` (`uuid NOT NULL`, FK `FK_ev_interconsult_eventuality` → `eventualities(id)` ON DELETE CASCADE, `@Index('IDX_ev_interconsult_eventuality_id')`)
     - `service_request_id` (`uuid NULL`, FK `FK_ev_interconsult_service_request` → `eventuality_service_requests(id)` ON DELETE SET NULL, `@Index('IDX_ev_interconsult_service_request_id')`)
     - `requesting_doctor_id` (`uuid NULL`, FK `FK_ev_interconsult_requesting_doctor` → `doctors(id)` ON DELETE SET NULL, `@Index('IDX_ev_interconsult_requesting_doctor_id')`)
     - `assigned_doctor_id` (`uuid NOT NULL`, FK `FK_ev_interconsult_assigned_doctor` → `doctors(id)` ON DELETE RESTRICT, `@Index('IDX_ev_interconsult_assigned_doctor_id')`)
     - `reason` (`text NOT NULL`) — `CHECK (char_length(trim("reason")) >= 3)` (`CHK_ev_interconsult_reason`)
     - `status` (`varchar(20) NOT NULL DEFAULT 'PENDING'`) — `CHECK ("status" IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'))` (`CHK_ev_interconsult_status`)
     - `is_discharge_report` (`boolean NOT NULL DEFAULT false`)
     - `primary_cie10_code` (`varchar(15) NULL`)
     - `secondary_cie10_codes` (`jsonb NOT NULL DEFAULT '[]'::jsonb`)
     - `reason_for_consultation` (`text NULL`)
     - `current_illness` (`text NULL`)
     - `physical_exam` (`text NULL`)
     - `medical_report` (`text NULL`)
     - `admission_diagnosis` (`text NULL`)
     - `discharge_diagnosis` (`text NULL`)
     - `general_treatment_notes` (`text NULL`)
     - `doctor_full_name` (`text NULL`)
     - `doctor_identity_card` (`varchar(50) NULL`)
     - `doctor_ms` (`varchar(100) NULL`)
     - `doctor_comezu` (`varchar(100) NULL`)
     - `doctor_specialty` (`text NULL`)
     - `started_at` (`timestamptz NULL`)
     - `signed_at` (`timestamptz NULL`)
     - `created_at` (`timestamptz NOT NULL DEFAULT now()`)
     - `updated_at` (`timestamptz NOT NULL DEFAULT now()`)
     - Índice compuesto `IDX_ev_interconsult_assigned_status` sobre `eventuality_interconsultations ("assigned_doctor_id", "status", "created_at")`.
  3. **Columnas en `eventuality_service_requests`:**
     - `assigned_doctor_id` (`uuid NULL`, FK `FK_service_requests_assigned_doctor` → `doctors(id)` ON DELETE SET NULL, `@Index('IDX_service_requests_assigned_doctor_id')`).
     - `interconsultation_id` (`uuid NULL`, FK `FK_service_requests_interconsultation` → `eventuality_interconsultations(id)` ON DELETE SET NULL, `@Index('IDX_service_requests_interconsultation_id')`).
  4. **Columnas en `eventuality_treatment_items`:**
     - `doctor_id` (`uuid NULL`, FK `FK_treatment_items_doctor` → `doctors(id)` ON DELETE SET NULL, `@Index('IDX_treatment_items_doctor_id')`).
     - `interconsultation_id` (`uuid NULL`, FK `FK_treatment_items_interconsultation` → `eventuality_interconsultations(id)` ON DELETE SET NULL, `@Index('IDX_treatment_items_interconsultation_id')`).
- **Cambios en `down`:** Elimina en orden inverso de dependencias las columnas e índices de `eventuality_treatment_items`, `eventuality_service_requests`, la tabla `eventuality_interconsultations`, y las columnas/índice/constraint de `eventualities`.

### 2.2. Entidades TypeORM y Compatibilidad Multi-Informe

- **Preservación de `@OneToOne` en `eventuality.medicalReport`:**
  - Se mantiene intacta la relación `@OneToOne` entre `Eventuality` y `EventualityMedicalReport` (`eventuality_medical_reports`) con su índice único `UQ_emr_eventuality_id` para garantizar cero regresiones en `reports`, `pdf`, `ocr` y consultas existentes.
- **Nueva entidad `EventualityInterconsultation` (`src/eventualities/entities/eventuality-interconsultation.entity.ts`, ≤ 165 líneas):**
  - Enum `InterconsultationStatus`: `PENDING`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`.
  - Mapea todas las columnas de `eventuality_interconsultations` con relaciones `@ManyToOne` explícitas hacia `Eventuality`, `EventualityServiceRequest`, `requestingDoctor` (`Doctor`) y `assignedDoctor` (`Doctor`) con sus respectivos `@Index(...)` y `foreignKeyConstraintName`.
- **Actualización de `Eventuality` (`src/eventualities/entities/eventuality.entity.ts`):**
  - Añade `queueSortAt?: Date | null`, `postponeCount: number`, y `@OneToMany('EventualityInterconsultation', 'eventuality') interconsultations?: EventualityInterconsultation[]`.
- **Actualización de `EventualityServiceRequest` (`src/eventualities/entities/eventuality-service-request.entity.ts`):**
  - Añade `assignedDoctorId?: string | null` (+ `@ManyToOne('Doctor') assignedDoctor`), e `interconsultationId?: string | null` (+ `@ManyToOne('EventualityInterconsultation') interconsultation`).
- **Actualización de `EventualityTreatmentItem` (`src/eventualities/entities/eventuality-treatment-item.entity.ts`):**
  - Añade `doctorId?: string | null` (+ `@ManyToOne('Doctor') doctor`), e `interconsultationId?: string | null` (+ `@ManyToOne('EventualityInterconsultation') interconsultation`).

---

## 3. Diseño Backend (`sis-sirca`)

### 3.1. Cola FIFO Estricta y Posponer (`EventualityQueueService` & `EventualityQueueController`)

1. **Nuevo helper puro `src/eventualities/helpers/aps-queue-fifo.helper.ts` (≤ 120 líneas, 100% libre de NestJS/TypeORM):**
   - `FifoQueueCandidate`: `{ id: string; queueNumber?: string | null; doctorId?: string | null; calledAt?: Date | string | null; queueSortAt?: Date | string | null; admissionDate?: Date | string | null; createdAt: Date | string }`.
   - `resolveQueueSortTimestamp(row: FifoQueueCandidate): number` — retorna el timestamp en milisegundos usando `queueSortAt ?? admissionDate ?? createdAt`, con desempate determinístico por `createdAt`.
   - `sortWaitingQueueFifo<T extends FifoQueueCandidate>(rows: readonly T[]): T[]` — ordena ascendentemente por `resolveQueueSortTimestamp`, luego `createdAt`, luego `id`.
   - `isEligibleWaitingRowForDoctor(row: FifoQueueCandidate, doctorId: string): boolean` — `row.calledAt == null && (!row.doctorId || row.doctorId === doctorId)`.
   - `findNextEligibleWaitingPatient<T extends FifoQueueCandidate>(rows: readonly T[], doctorId: string): T | null` — retorna el primer registro elegible según `sortWaitingQueueFifo`.
   - `assertFifoClaimAllowed(params: { target: FifoQueueCandidate; waitingRows: readonly FifoQueueCandidate[]; doctorId: string }): void`:
     - Si `target.calledAt != null && target.doctorId === doctorId`, permite continuar atención sin error.
     - Si `target.calledAt != null && target.doctorId !== doctorId`, lanza `InvalidDomainOperationException` indicando que el paciente ya está siendo atendido por otro médico.
     - Si `target.calledAt == null`: verifica que `target.doctorId` sea `null` o igual a `doctorId`; luego encuentra `next = findNextEligibleWaitingPatient(waitingRows, doctorId)`. Si `next && next.id !== target.id`, lanza `InvalidDomainOperationException` con el mensaje: ``Debe respetar el orden de llegada. El siguiente turno por atender es ${next.queueNumber || 'el primero en espera'}.``.
   - `assertFifoPostponeAllowed(params: { target: FifoQueueCandidate; waitingRows: readonly FifoQueueCandidate[]; doctorId: string }): void`:
     - Exige `target.calledAt == null` y que `target.id` sea el `next.id` de `findNextEligibleWaitingPatient`; de lo contrario lanza `InvalidDomainOperationException`.

2. **Actualización de `aps-queue-display.helper.ts` y consultas de cola:**
   - Añadir `queueSortAt?: Date | string | null` a `QueueDisplaySourceRow` y `QueueDisplayEntityInput`.
   - En `buildQueueDisplaySnapshot`: ordenar `waitingRows` utilizando `resolveQueueSortTimestamp` (`queueSortAt ?? admissionDate ?? createdAt`) para que al posponer al #1, la Pantalla TV muestre inmediatamente al nuevo #1 en la parte superior de **«Próximos en Pasar»** y mueva al pospuesto al final.
   - En `EventualitiesService.getDoctorQueue` (`filter === 'QUEUE'`): ordenar los resultados en espera (`e.calledAt IS NULL`) por `COALESCE(e.queueSortAt, e.admissionDate, e.createdAt) ASC, e.createdAt ASC` (y mantener primero los ya llamados por el médico con `e.calledAt IS NOT NULL AND e.doctorId = :doctorId` para facilitar «Continuar Atención»).

3. **Actualización de `EventualityQueueService` (`src/eventualities/services/eventuality-queue.service.ts`, ≤ 245 líneas, mantiene 2 dependencias):**
   - En `claimPatient(eventualityId, userId)`:
     - Adquiere `SELECT pg_advisory_xact_lock(hashtext($1))` con `aps_queue:${dateStrCaracas}` al inicio de la transacción para serializar llamados simultáneos de médicos.
     - Carga el `eventuality` destino y las eventualidades `APS` activas en `DOCTOR_QUEUE` del día (`calledAt IS NULL`).
     - Ejecuta `assertFifoClaimAllowed({ target: eventuality, waitingRows, doctorId: user.doctorId })`.
     - Si `eventuality.calledAt != null && eventuality.doctorId === user.doctorId`, retorna `eventuality` sin re-disparar llamado innecesario.
     - Si estaba en espera (`calledAt == null`), asigna `doctorId = user.doctorId`, `calledAt = new Date()`, persiste y registra hook post-commit `emitQueueUpdated({ action: 'CALLED', ... })`.
   - Nuevo método `@Transactional() postponeQueuePatient(eventualityId: string, userId: string, reason?: string): Promise<Eventuality>`:
     - Valida perfil `Doctor` habilitado (`!isMedicalAuditor`, `canAttendAps !== false`).
     - Adquiere `pg_advisory_xact_lock` de la cola del día.
     - Valida con `assertFifoPostponeAllowed(...)` que sea el primer paciente elegible en espera y no haya sido llamado todavía.
     - Actualiza `eventuality.queueSortAt = new Date()`, `eventuality.postponeCount = (eventuality.postponeCount ?? 0) + 1`, y si `eventuality.doctorId === user.doctorId` (pre-asignado que no se presentó), libera `eventuality.doctorId = null` para que cualquiera en la cola pueda llamarlo al regresar.
     - Registra en log interno únicamente `eventualityId`, `postponeCount` y `requestId` (cero PHI).
     - Emite `aps.queue.updated` (`action: 'UPDATED'`) post-commit.

4. **Actualización de `EventualityQueueController` (`src/eventualities/controllers/eventuality-queue.controller.ts`, ≤ 60 líneas):**
   - Nuevo DTO `src/eventualities/dto/postpone-queue-patient.dto.ts` (≤ 30 líneas): `readonly reason?: string` (`@IsOptional()`, `@IsString()`, `@MaxLength(300)`, `@Transform` trim).
   - Nuevo endpoint `POST /eventualities/:id/postpone-queue`:
     - `@RequirePermissions('attend:aps', 'update:eventualities')`
     - `@Param('id', ParseUUIDPipe) id: string`
     - Delega en `eventualityQueueService.postponeQueuePatient(id, user.userId, dto.reason)`.

---

### 3.2. Interconsultas en la Misma Eventualidad APS + Multi-Informe y Egreso

1. **Helper puro `src/eventualities/helpers/interconsultation.helper.ts` (≤ 120 líneas):**
   - `assertDoctorCanAttendInterconsultation(params: { interconsultation: Pick<EventualityInterconsultation, 'assignedDoctorId' | 'status'>; userDoctorId?: string | null; userPermissions: readonly string[]; isMedicalAuditor?: boolean }): void`:
     - Bloquea `isMedicalAuditor` y usuarios sin permiso clínico.
     - Exige que `interconsultation.status !== InterconsultationStatus.CANCELLED`.
     - Si el usuario tiene `attend:aps` o `attend:consultations` (no `manage:eventualities`/`update:eventualities`), exige `userDoctorId === interconsultation.assignedDoctorId`.
   - `buildInterconsultationReportSnapshot(dto: SaveInterconsultationDto, doctor: Doctor | null, complete: boolean)` — construye de forma explícita (sin `...dto` spread) los campos clínicos y firma del médico interconsultante.
   - `hasOpenInterconsultations(rows: readonly Pick<EventualityInterconsultation, 'status'>[]): boolean` — retorna `true` si existe al menos una en `PENDING` o `IN_PROGRESS`.

2. **Servicio dedicado `src/eventualities/services/eventuality-interconsultation.service.ts` (≤ 260 líneas, 3 dependencias: `DataSource`, `EventualityQueueService`, `NursingOrdersCommandService`):**
   - `findForDoctor(userId: string, query: QueryDoctorInterconsultationsDto)`:
     - Resuelve `doctorId` del usuario autenticado (o permite filtro global si `isAuditor` o `manage:eventualities`).
     - Consulta `EventualityInterconsultation` con `relations: { eventuality: { person: true, contractPerson: { contract: true, plan: true }, medicalReport: true }, requestingDoctor: true, assignedDoctor: true }`.
     - Filtra por `status` (`PENDING`, `IN_PROGRESS`, `COMPLETED`, o `ALL`; por defecto `PENDING, IN_PROGRESS`), paginado con `PaginationQueryDto`.
   - `@Transactional() startInterconsultation(interconsultationId: string, userId: string): Promise<EventualityInterconsultation>`:
     - Valida ownership mediante `assertDoctorCanAttendInterconsultation`.
     - Si está `PENDING`, transiciona a `IN_PROGRESS` y fija `startedAt = new Date()`.
   - `@Transactional() saveInterconsultation(eventualityId: string, interconsultationId: string, dto: SaveInterconsultationDto, userId: string): Promise<Eventuality>`:
     - Carga `eventuality` y `interconsultation` (verificando `interconsultation.eventualityId === eventualityId`).
     - Valida `assertReportEditAllowed(eventuality)` y `assertDoctorCanAttendInterconsultation(...)`.
     - Si `dto.completeInterconsultation === true`, exige `dto.primaryCie10Code` (o código ya guardado en `interconsultation.primaryCie10Code`).
     - Actualiza los campos del informe en `eventuality_interconsultations` (incluyendo firma y `isDischargeReport = true` al completar).
     - **Tratamientos aislados por `interconsultationId`:**
       - Si `dto.treatmentItems !== undefined`: valida los ítems contra inventario (`assertMedicationVariantsValidInTx`: solo `InventoryProductType.MEDICAMENTO`, y en `NURSING_ORDER` exige `inventoryVariantId` válido); elimina **únicamente** `EventualityTreatmentItem` donde `{ eventualityId, interconsultationId }` (preservando intactos los del médico APS inicial y de otras interconsultas); inserta los nuevos ítems con `doctorId` e `interconsultationId`.
       - Sincroniza enfermería mediante `nursingOrdersCommandService.syncOrderFromConsultation(...)` con todos los ítems `NURSING_ORDER` de la eventualidad (usando la nueva lógica incremental que respeta órdenes previas `IN_PROGRESS`/`APPLIED` y genera una orden nueva solo para ítems aún no asignados a una orden activa/aplicada).
     - **Solicitudes de servicio aisladas por `interconsultationId`:**
       - Si `dto.serviceRequests !== undefined`: exige `medicalServiceId` del catálogo para cada solicitud nueva; reemplaza **únicamente** las solicitudes `PENDING` donde `{ eventualityId, interconsultationId }` (preservando las del primer médico y las ya `CONVERTED`).
     - **Egreso y cierre de la eventualidad:**
       - Si `dto.completeInterconsultation === true`:
         - Marca `interconsultation.status = COMPLETED`, `interconsultation.signedAt = new Date()`, `interconsultation.isDischargeReport = true`.
         - Actualiza `eventuality.dischargeDate = new Date()`, y si existe `eventuality.medicalReport` actualiza `dischargeDiagnosis` si fue provisto.
         - Verifica si quedan otras interconsultas en `PENDING` o `IN_PROGRESS` en esa eventualidad: si ya no queda ninguna abierta, transiciona `eventuality.status = EventualityStatus.WAITING_INVOICE`, ejecuta `tryAssignApsDefaultServiceOnClose` si `eventuality.medicalServiceId` es `null`, y registra hook post-commit `eventualityQueueService.emitQueueUpdated({ action: 'ATTENDED', ... })`.

3. **Controlador segregado `src/eventualities/controllers/eventuality-interconsultation.controller.ts` (≤ 95 líneas):**
   - `@Controller('eventualities')`, registrado en `EventualitiesModule` **antes** de `EventualitiesController`.
   - `GET /eventualities/doctor/interconsultations` (`@RequirePermissions('attend:aps', 'attend:consultations', 'audit:medical', 'read:eventualities')`)
   - `POST /eventualities/interconsultations/:interconsultationId/start` (`@RequirePermissions('attend:aps', 'attend:consultations')`, `ParseUUIDPipe`)
   - `PUT /eventualities/:id/interconsultations/:interconsultationId` (`@RequirePermissions('attend:aps', 'attend:consultations')`, `ParseUUIDPipe` en ambos params)
   - DTOs dedicados (CERO `@ApiProperty`, clases con `readonly` y `@Transform` trim):
     - `src/eventualities/dto/query-doctor-interconsultations.dto.ts` (extends `PaginationQueryDto`, ≤ 40 líneas)
     - `src/eventualities/dto/save-interconsultation.dto.ts` (reutiliza `TreatmentItemDto` y `ServiceRequestItemDto`, ≤ 75 líneas)

4. **Integración en el Flujo APS Inicial (`EventualityClinicalAttentionService` + `eventuality-clinical-persistence.helper.ts`):**
   - **Protección multi-médico en `replaceConsultationTreatmentItemsInTx`:**
     - Elimina únicamente los ítems donde `{ eventualityId, interconsultationId: IsNull() }` para nunca borrar tratamientos registrados por un interconsultante.
     - Inserta `doctorId: doctor?.id ?? null` e `interconsultationId: null`.
     - Valida mediante nuevo helper `src/eventualities/helpers/prescription-variant-guard.helper.ts` (≤ 75 líneas):
       - Si viene `inventoryVariantId`, la variante debe existir y su producto debe ser `InventoryProductType.MEDICAMENTO` (rechaza `MATERIAL_MEDICO` con `InvalidDomainOperationException`).
       - Si `applicationMode === TreatmentApplicationMode.NURSING_ORDER`, exige `inventoryVariantId` obligatorio (sin texto libre) y sincroniza `medicationName`, `presentation` y `administrationRoute` autoritativamente desde la variante del catálogo en servidor (impidiendo manipulación de estos 3 campos).
   - **Órdenes de servicio en `syncPendingServiceRequests`:**
     - Opera únicamente sobre filas donde `interconsultationId IS NULL`.
     - Para `eventuality.type === EventualityType.APS`: exige que toda solicitud nueva tenga un `medicalServiceId` UUID válido perteneciente a un `MedicalService` activo en BD (rechaza texto libre sin `medicalServiceId` con `InvalidDomainOperationException`), derivando `serviceName` desde `MedicalService.name`.
     - Para `requestType === ServiceRequestType.CONSULTATION` con `assignedDoctorId`:
       - Exige `clinicalJustification` con al menos 3 caracteres (`InvalidDomainOperationException`).
       - Valida que `assignedDoctorId` exista como `Doctor` activo (`isActive = true`) y no sea `isMedicalAuditor`.
       - Crea o actualiza la fila correspondiente en `eventuality_interconsultations` (`status = PENDING`, `requestingDoctorId = doctorId`, `assignedDoctorId`, `reason = sr.clinicalJustification`, `serviceRequestId = savedSr.id`).
       - Si una orden de interconsulta pendiente es removida antes de ser iniciada/completada, marca su `EventualityInterconsultation` vinculada como `CANCELLED` (nunca borra una ya `IN_PROGRESS` o `COMPLETED`).
   - **Transición inteligente en `applyConsultationOutcomeInTx`:**
     - Al finalizar consulta APS (`dto.completeConsultation === true`): consulta si la eventualidad tiene interconsultas en estado `PENDING` o `IN_PROGRESS`.
     - Si **sí** tiene interconsultas abiertas: transiciona `eventuality.status = EventualityStatus.CLINIC_PROCESS` (sale de la cola TV porque ya completó la primera atención, pero permanece abierta para el médico interconsultante sin pasar aún a `WAITING_INVOICE`).
     - Si **no** tiene interconsultas abiertas: conserva el flujo estándar a `EventualityStatus.WAITING_INVOICE` + `dischargeDate = new Date()` + `tryAssignApsDefaultServiceOnClose`.

5. **Soporte Multi-Orden en Enfermería (`NursingOrdersCommandService` + `nursing-order-persistence.helper.ts`):**
   - Actualmente `syncOrderFromConsultation` retorna `null` si existe alguna orden `IN_PROGRESS` o `APPLIED`, ignorando medicamentos nuevos agregados luego por el médico interconsultante.
   - **Nueva regla:**
     - Consultar `treatment_application_order_items` de todas las órdenes no canceladas (`status != CANCELLED`) de la `eventualityId`, recolectando el conjunto de `treatmentItemId` ya cubiertos por órdenes `IN_PROGRESS` o `APPLIED`.
     - Filtrar `nursingItems` excluyendo los que ya pertenecen a una orden `IN_PROGRESS` o `APPLIED`.
     - Si existe una orden `PENDING`, actualizarla únicamente con los ítems pendientes restantes (o cancelarla si quedaron 0 ítems pendientes); si no existe orden `PENDING` y hay ítems nuevos pendientes, crear una nueva `TreatmentApplicationOrder` (`PENDING`) con los ítems del interconsultante.

6. **Acceso Clínico y Detalle de Eventualidad (`consultation-ownership.helper.ts` & `EventualitiesService`):**
   - Incluir `'interconsultations'`, `'interconsultations.assignedDoctor'`, `'interconsultations.requestingDoctor'` en `EVENTUALITY_CLINICAL_RELATIONS` para que `GET /eventualities/:id` devuelva el historial completo de informes.
   - En `assertDoctorClinicalAccess`: permitir lectura/acceso en `EventualitiesController.findOne` y descarga de PDFs si el médico tiene `attend:consultations` o `attend:aps` y está asignado en `eventuality.interconsultations`.

7. **PDF Multi-Informe (`src/eventualities/helpers/interconsultation-pdf-data.helper.ts` + `EventualityPdfService`):**
   - Extraer la construcción de secciones de interconsultas al helper puro `src/eventualities/helpers/interconsultation-pdf-data.helper.ts` (≤ 95 líneas) para no ampliar `EventualityPdfService`.
   - `GET /eventualities/:id/medical-report/pdf` acepta query opcional `?interconsultationId=<uuid>`:
     - Sin query param: renderiza el informe inicial de APS + sección secuencial con cada interconsulta `COMPLETED` (indicando médico interconsultante, especialidad, MPPS, firma digital, razón y diagnóstico de egreso).
     - Con `interconsultationId`: renderiza exclusivamente el informe del médico interconsultante seleccionado.

---

### 3.3. Solicitudes Pendientes para Operaciones (`GET /eventualities/service-requests`)

- En `src/eventualities/dto/find-service-requests.dto.ts`: añadir `readonly excludeInternalInterconsultations?: boolean` (`@IsOptional()`, transform boolean compatible con query strings).
- En `EventualitiesService.getServiceRequests` (o helper `eventuality-query.helper.ts` para no incrementar líneas en `EventualitiesService`):
  - Cargar relación `assignedDoctor` y `medicalService`.
  - Cuando `excludeInternalInterconsultations === true`, agregar condición `(sr.requestType != 'CONSULTATION' OR sr.assignedDoctorId IS NULL)` para excluir las interconsultas internas que se resuelven directamente entre médicos dentro de la misma eventualidad APS y mostrar todas las órdenes externas de estudios, citas con especialistas externos y hospitalizaciones.
- En el listado APS (`findAll` cuando `type = 'APS'`): incluir el conteo de solicitudes externas pendientes (`pendingExternalRequestsCount`) mediante subconsulta o carga agrupada eficiente (sin N+1) para resaltar en Operaciones qué pacientes tienen órdenes listas para gestionar.

---

### 3.4. Dictado Clínico por Voz + Estructuración IA (`ClinicalDictationService`)

1. **DTO `src/eventualities/dto/structure-clinical-dictation.dto.ts` (≤ 45 líneas):**
   - `readonly transcript: string` (`@IsString()`, `@IsNotEmpty()`, `@MaxLength(8000)`, `@Transform` trim).
   - `readonly mode?: 'FULL' | 'FIELD'` (`@IsOptional()`, `@IsIn(['FULL', 'FIELD'])`).
2. **Helper puro `src/eventualities/helpers/clinical-dictation.helper.ts` (≤ 95 líneas):**
   - `StructuredClinicalDictation`: `{ reasonForConsultation: string | null; vitalSigns: { ta: string | null; fc: string | null; fr: string | null; temp: string | null; satO2: string | null; weight: string | null }; currentIllness: string | null; physicalExam: string | null; medicalReport: string | null }`.
   - `buildClinicalDictationSystemPrompt()`: instruye al modelo a redactar en español clínico profesional, organizar únicamente los hechos mencionados en el dictado dentro de las 5 secciones, normalizar signos vitales numéricos cuando sean dictados, dejar `null` en campos no mencionados y **excluir estrictamente** medicamentos o indicaciones de récipe médico.
   - `parseAndSanitizeDictationResponse(rawContent: string): StructuredClinicalDictation`: parsea JSON de forma defensiva y sanitiza cada propiedad como `string | null`.
3. **Servicio `src/eventualities/services/clinical-dictation.service.ts` (≤ 125 líneas, 1 dependencia: `@Inject(config.KEY) configService`):**
   - Verifica presencia de `openrouter.apiKey`; instancia cliente `OpenAI({ apiKey, baseURL: 'https://openrouter.ai/api/v1' })`.
   - Ejecuta `chat.completions.create` con `temperature: 0.1` y `response_format: { type: 'json_object' }`.
   - **Cero-PHI estricto:** jamás registra `transcript`, `messages` ni la respuesta JSON en logs; solo registra duración y `requestId` (`getRequestId()`).
   - Envuelve cualquier fallo de proveedor en `ExternalServiceException` preservando `originalError`.
4. **Controlador `src/eventualities/controllers/eventuality-clinical-dictation.controller.ts` (≤ 45 líneas):**
   - `@Controller('eventualities')`, registrado en `EventualitiesModule` antes de `EventualitiesController`.
   - `POST /eventualities/clinical-dictation/structure` (`@RequirePermissions('attend:aps', 'attend:consultations')`).

---

## 4. Diseño Frontend (`sirca-front-app`)

### 4.1. Tipos y Hooks Compartidos (`lib/types.ts` & `hooks/useEventualities.ts`)

- En `lib/types.ts`:
  - Añadir a `Eventuality`: `queueSortAt?: string | null; postponeCount?: number; interconsultations?: EventualityInterconsultation[]; pendingExternalRequestsCount?: number;`.
  - Definir `InterconsultationStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'` e interfaz `EventualityInterconsultation`.
  - Añadir a `ServiceRequestInput` / `EventualityServiceRequest`: `assignedDoctorId?: string | null; assignedDoctor?: Doctor | null; interconsultationId?: string | null;`.
  - Añadir a `TreatmentItemInput` / `EventualityTreatmentItem`: `doctorId?: string | null; interconsultationId?: string | null;`.
  - Definir `StructuredClinicalDictationResponse` para el resultado del endpoint de dictado IA.
- En `hooks/useEventualities.ts` (o nuevo hook especializado `hooks/useApsInterconsultations.ts` si `useEventualities.ts` supera límites recomendados):
  - `postponeQueuePatient(eventualityId: string, reason?: string)`
  - `getDoctorInterconsultations(params?: { status?: string; page?: number; limit?: number })`
  - `startInterconsultation(interconsultationId: string)`
  - `saveInterconsultation(eventualityId: string, interconsultationId: string, payload: SaveInterconsultationPayload)`
  - `structureClinicalDictation(transcript: string, mode?: 'FULL' | 'FIELD')`

### 4.2. Panel Médico (`DoctorDashboardManager.tsx` & `DoctorInterconsultationsTab.tsx`)

1. **Corrección del llamado en sala de espera:**
   - En `handleAttendPatient(evt)`: ejecutar `await claimPatient(evt.id)` **siempre que** `!evt.calledAt || (doctorId && evt.doctorId !== doctorId)`.
   - Si `claimPatient` lanza error (ej. violación FIFO o ya tomado por otro médico), mostrar alerta visible en `DoctorDashboardManager` y **no** navegar al workspace hasta refrescar la cola.
2. **Orden estricto FIFO y acción «No se presentó / Posponer»:**
   - Calcular `nextEligibleWaitingId` sobre `queueItems` filtrando `calledAt == null && (!doctorId || evt.doctorId === doctorId)` ordenados por `queueSortAt ?? admissionDate ?? createdAt`.
   - En la fila #1 (`evt.id === nextEligibleWaitingId`):
     - Badge destacado **«Siguiente en Turno»**.
     - Botón primario **«Llamar y Atender»** + botón secundario **«No se presentó»** (con confirmación rápida antes de ejecutar `postponeQueuePatient` y recargar cola).
   - En filas ya llamadas por el mismo médico (`evt.calledAt != null && evt.doctorId === doctorId`):
     - Botón **«Continuar Atención»** siempre habilitado.
   - En filas #2+ en espera:
     - Botón deshabilitado con etiqueta **«En espera de turno»** y tooltip explicativo (`Atiende primero el turno ${nextEligibleTurn}`), impidiendo saltarse pacientes.
3. **Nueva pestaña «Interconsultas (N)» (`components/dashboard/medical/DoctorInterconsultationsTab.tsx`):**
   - Muestra badge con el contador de interconsultas `PENDING` / `IN_PROGRESS` asignadas al médico autenticado.
   - Lista paciente, cédula, número de siniestro, médico remitente, especialidad solicitada, **Razón de la interconsulta**, fecha y botón **«Atender Interconsulta»** que llama `startInterconsultation` y navega a `/dashboard/medico/atencion/${ic.eventualityId}?interconsultationId=${ic.id}`.

### 4.3. Estación Clínica APS en Modo Interconsulta (`ApsConsultationWorkspace.tsx` & `useApsConsultationForm.ts`)

- Leer `interconsultationId` de `useSearchParams()`.
- Si `interconsultationId` está presente:
  - Mostrar componente `InterconsultationContextBanner.tsx` con la razón de interconsulta, médico remitente y un resumen colapsable de solo lectura del **Informe Inicial del Médico APS** (motivo, CIE-10, enfermedad actual, examen físico, conducta), además de las indicaciones/medicamentos previos registrados por el médico APS (en solo lectura).
  - Los editores de Tab 1 (`ApsEvaluationTab`), Tab 2 (`ApsPrescriptionTab`, filtrada a los ítems de esta interconsulta + visualización en solo lectura de los ítems previos del primer médico) y Tab 3 (`ApsServiceOrdersTab`, mostrando órdenes previas + nuevas del interconsultante) operan sobre el borrador de la interconsulta.
  - Botones de acción guardan/finalizan vía `PUT /eventualities/:id/interconsultations/:interconsultationId` con etiqueta **«Finalizar y Emitir Egreso»** cuando `completeInterconsultation = true`.
  - Modal de éxito permite descargar el Informe Médico (con egreso), Récipe Médico, Órdenes de Servicio y Orden de Enfermería si aplica.
- En `useApsConsultationForm.ts`: añadir `savePrescriptionItemsImmediate(nextItems)` para persistir borrador en backend inmediatamente al pulsar **«Guardar Medicamento»**, **Editar** o **Eliminar** en `ApsPrescriptionTab`, tanto en modo consulta APS normal como en modo interconsulta.

### 4.4. Dictado por Voz en Evaluación Clínica (`ApsEvaluationTab.tsx` & `ApsVoiceDictationBar.tsx`)

- **Nuevo hook `hooks/useSpeechDictation.ts`:**
  - Encapsula `window.SpeechRecognition || window.webkitSpeechRecognition` con `lang = 'es-VE'`, `continuous = true`, `interimResults = true`.
  - Expone `{ isSupported, isListening, interimText, error, start, stop }` limpiando listeners al desmontar.
- **Nuevo componente `components/dashboard/medical/aps-workspace/ApsVoiceDictationBar.tsx`:**
  - Ubicado en `ApsEvaluationTab.tsx` (oculto en `isReadOnlyAuditor`).
  - Permite grabar dictado continuo en un cuadro editable en vivo; al detener o pulsar **«Organizar con IA»**, llama `POST /eventualities/clinical-dictation/structure`.
  - Muestra vista previa con casillas por sección (**Motivo de Consulta**, **Signos Vitales**, **Enfermedad Actual**, **Examen Físico**, **Conducta Médica y Resumen**) y selector **«Añadir al texto actual»** o **«Reemplazar»** antes de aplicar al formulario.
  - Si el navegador no soporta Web Speech API, muestra aviso claro y mantiene el cuadro de texto pegable + botón **«Organizar con IA»**.
- **Micrófono por campo (`MarkdownMedicalEditor.tsx` y `Motivo de Consulta`):**
  - Añade botón compacto de micrófono en la barra de `MarkdownMedicalEditor` y al extremo derecho del input de `Motivo de Consulta` para dictar directamente en ese campo sin pasar por el organizador completo.

### 4.5. Rediseño del Récipe Médico (`ApsPrescriptionTab.tsx` & `InventoryVariantPicker.tsx`)

1. **Ajuste en `InventoryVariantPicker.tsx`:**
   - Nueva prop opcional `hideStock?: boolean` (default `false`, preservando comportamiento actual en Inventario y Enfermería).
   - Cuando `hideStock === true`:
     - No renderiza `stockBadge`, `currentStock`, `unitOfMeasure` de stock ni alertas `nearExpiry` («Vence pronto» / «Sin stock» / «Stock bajo»).
     - Muestra únicamente nombre del producto, concentración, SKU y presentación/vía.
2. **Flujo uno-por-uno y bloqueo en `ApsPrescriptionTab.tsx`:**
   - **Panel superior «Agregar / Editar Medicamento»** (oculto si `isReadOnlyAuditor`):
     - Selector de modalidad: **«Récipe Ambulatorio»** (`AMBULATORY_RECIPE`) vs **«Enfermería SIRCA»** (`NURSING_ORDER`).
     - En **Récipe Ambulatorio**: toggle **«Catálogo SIRCA»** vs **«Texto libre (externo)»**; en modo catálogo usa `InventoryVariantPicker` con `productType="MEDICAMENTO"` y `hideStock={true}` (jamás `MATERIAL_MEDICO`). Todos los campos son editables; al elegir del catálogo se pre-rellenan Nombre, Presentación y Vía.
     - En **Enfermería SIRCA**: fuerza exclusivamente **«Catálogo SIRCA»** (oculta el botón «Texto libre»); usa `InventoryVariantPicker` con `productType="MEDICAMENTO"` y `hideStock={true}`; los campos **Nombre y Concentración**, **Presentación** y **Vía** quedan **bloqueados (`disabled` + estilo solo lectura, sin chips rápidos)**; permanecen editables **Dosis**, **Frecuencia** (con chips), **Duración** (con chips), **Indicación adicional** y **Cantidad solicitada** (sin mostrar stock disponible ni advertencias de stock).
     - Botón explícito **«Guardar Medicamento»** (o **«Actualizar Medicamento»** si está editando un renglón existente) + botón **«Cancelar»** cuando aplica. Al hacer clic: valida campos obligatorios (`medicationName`, `dosage`, `frequency`, `duration`, y en `NURSING_ORDER`: `inventoryVariantId` + `quantityRequested > 0`), agrega/actualiza en la lista y ejecuta `onSaveDraftItems(nextItems)` para dejarlo persistido en backend al instante.
   - **Lista inferior «Medicamentos Guardados en el Récipe»:**
     - Muestra cada medicamento guardado en tarjeta limpia (badge de modalidad, nombre, dosis, frecuencia, duración, presentación/vía, indicación adicional, y en `NURSING_ORDER` cantidad solicitada sin stock) con botones **«Editar»** y **«Eliminar»** (que también auto-guardan en backend).

### 4.6. Órdenes del Catálogo Clínico y Pendientes en Operaciones (`ApsServiceOrdersTab.tsx` & `ApsOperationsManager.tsx`)

1. **`ApsServiceOrdersTab.tsx` (vista del médico):**
   - Eliminar completamente el componente interno `ServiceEligibilityBadge` (sin badges de `Cubierto`, `Fuera de plan`, `Excluido`, `En carencia`).
   - Eliminar el modo «Texto libre» y las props `personId` / `contractPersonId` (ya no consulta `usePersonBenefits` en el workspace clínico).
   - Para cada orden: buscador obligatorio contra servicios activos de la clínica (`MedicalService`), con filtro por tipo (`LABORATORIO`, `IMAGEN`, `ESTUDIO_ESPECIAL`, `CONSULTA`, `PROCEDIMIENTO`) y selección obligatoria de `medicalServiceId`.
   - Los chips de 1 clic (`FREQUENT_SERVICE_ORDERS`) se emparejan dinámicamente contra `activeServices` del catálogo real de la clínica (mostrando únicamente servicios existentes con su `medicalServiceId`, o un mensaje guía para buscar en el catálogo si alguno no está configurado).
   - Cuando `sr.requestType === 'CONSULTATION'` (**Interconsulta**):
     - Mostrar selector obligatorio de **Médico Destino** (`assignedDoctorId`, alimentado por `useDoctors()` filtrando `isActive && !isMedicalAuditor`, excluyendo el `doctorId` actual si existe).
     - Mostrar campo obligatorio **Razón de la Interconsulta** (`clinicalJustification`, mínimo 3 caracteres).
2. **`ApsOperationsManager.tsx` + `ApsPendingRequestsPanel.tsx`:**
   - Añadir barra/pestaña **«Solicitudes Pendientes»** con contador en vivo de solicitudes `PENDING` externas (`excludeInternalInterconsultations=true`) y badge numérico clicable en cada fila de la tabla APS que tenga órdenes externas pendientes.
   - Al hacer clic en una fila o en la pestaña **«Solicitudes Pendientes»**, se abre el flujo de derivación (`PendingServiceRequestsSection` / modal operativo) con `BeneficiaryServiceSelector` donde **el personal administrativo sí ve** el estado real de cada estudio/consulta en el plan del afiliado (`Cubierto`, `En carencia`, `Fuera de plan`, `Excluido`), además del botón para descargar el PDF oficial de **Órdenes de Servicio**.

---

## 5. Cumplimiento de Estándares (`AGENTS.md`), Manejo de Errores, Cero-PHI y Estrategia TDD

### 5.1. Límites de Líneas y Dependencias (`AGENTS.md`)

| Archivo Nuevo / Editado | Rol | Presupuesto Máximo | Dependencias en Constructor |
| :--- | :--- | :--- | :--- |
| `aps-queue-fifo.helper.ts` | Helper puro orden FIFO | ≤ 120 líneas | 0 (puro) |
| `EventualityQueueService` | Cola APS, claim FIFO y posponer | ≤ 245 líneas (duro 300) | 2 (`DataSource`, `EventEmitter2`) |
| `EventualityQueueController` | Endpoints cola, TV y postpone | ≤ 60 líneas (duro 250) | 1 (`EventualityQueueService`) |
| `EventualityInterconsultation` | Entidad multi-informe interconsulta | ≤ 165 líneas (duro 250) | N/A (entidad) |
| `interconsultation.helper.ts` | Helper puro validación/mapeo interconsulta | ≤ 120 líneas | 0 (puro) |
| `EventualityInterconsultationService` | Sub-servicio interconsultas + egreso | ≤ 260 líneas (duro 300) | 3 (`DataSource`, `EventualityQueueService`, `NursingOrdersCommandService`) |
| `EventualityInterconsultationController` | Endpoints interconsultas médico | ≤ 95 líneas (duro 250) | 1 (`EventualityInterconsultationService`) |
| `prescription-variant-guard.helper.ts` | Validación `MEDICAMENTO` y bloqueo enfermería | ≤ 75 líneas | 0 (helper TX) |
| `interconsultation-pdf-data.helper.ts` | Helper puro secciones PDF multi-informe | ≤ 95 líneas | 0 (puro) |
| `clinical-dictation.helper.ts` | Prompt y sanitizador dictado IA | ≤ 95 líneas | 0 (puro) |
| `ClinicalDictationService` | Integración OpenRouter Cero-PHI | ≤ 125 líneas (duro 300) | 1 (`ConfigType`) |
| `EventualityClinicalDictationController` | Endpoint POST dictado IA | ≤ 45 líneas (duro 250) | 1 (`ClinicalDictationService`) |
| `EventualitiesService` / `EventualityPdfService` | Archivos heredados | **0 líneas agregadas** a métodos nuevos; delegar todo a sub-servicios/helpers | Sin nuevas dependencias |

### 5.2. Manejo de Errores y Privacidad Cero-PHI

- **Excepciones de dominio:**
  - Salto de turno FIFO, posponer turno que no es #1, selección de `MATERIAL_MEDICO` en récipe, `NURSING_ORDER` sin variante de catálogo, orden APS sin `medicalServiceId`, interconsulta sin `assignedDoctorId` o sin `reason`: `InvalidDomainOperationException` (`400`).
  - Acceso de médico auditor o médico no asignado a interconsulta: `UnauthorizedDomainException` (`403`).
  - Eventualidad o interconsulta inexistente: `EntityNotFoundException` (`404`).
  - Fallo de OpenRouter en dictado clínico: `ExternalServiceException` (`502`) preservando `originalError`.
- **Cero-PHI:**
  - Prohibido usar `console.log` o registrar `transcript`, diagnósticos CIE-10, hallazgos médicos o nombres clínicos en logs de backend; registrar exclusivamente `eventualityId`, `interconsultationId`, `doctorId`, `postponeCount` y `requestId`.
  - Mantener `GET /eventualities/queue-display` y `/stream` estrictamente en formato Cero-PHI.

### 5.3. Estrategia de Pruebas (TDD — Red → Green)

1. **`aps-queue-fifo.helper.spec.ts`:** ordenamiento por `queueSortAt ?? admissionDate ?? createdAt`, desempate por `createdAt`, detección de #1 elegible considerando pacientes pre-asignados a otros médicos, rechazo en `assertFifoClaimAllowed` cuando intenta saltar al #2, habilitación al #2 tras posponer al #1.
2. **`eventuality-queue.service.spec.ts`:** `claimPatient` exitoso para #1 pre-asignado sin `calledAt` (corrige el bug de sala de espera), idempotencia para paciente ya llamado (`Continuar Atención`), rechazo FIFO al intentar llamar al #2, `postponeQueuePatient` actualizando `queueSortAt` e incrementando `postponeCount` + emisión post-commit de `aps.queue.updated`.
3. **`interconsultation.helper.spec.ts` y `eventuality-interconsultation.service.spec.ts`:** creación desde consulta APS con `assignedDoctorId` + `reason`, transición de APS a `CLINIC_PROCESS` cuando hay interconsulta abierta, `startInterconsultation`, `saveInterconsultation` preservando `treatmentItems` y `serviceRequests` del médico inicial, generación de orden de enfermería adicional tras orden previa `APPLIED`, y cierre a `WAITING_INVOICE` + `isDischargeReport = true` al completar la última interconsulta.
4. **`prescription-variant-guard.helper.spec.ts` y `eventuality-clinical-attention.service.spec.ts`:** rechazo de `MATERIAL_MEDICO` en récipe, exigencia de `inventoryVariantId` y sobrescritura autoritativa de `medicationName`/`presentation`/`administrationRoute` desde variante en `NURSING_ORDER`, exigencia de `medicalServiceId` en órdenes APS, y preservación de ítems de interconsulta al guardar borrador APS.
5. **`nursing-orders-command.service.spec.ts`:** creación de una nueva orden `PENDING` cuando el médico interconsultante agrega ítems `NURSING_ORDER` tras existir una orden previa `APPLIED` o `IN_PROGRESS`.
6. **`clinical-dictation.helper.spec.ts` y `clinical-dictation.service.spec.ts`:** parseo y sanitización de respuesta JSON de OpenRouter, ausencia de campos de récipe, manejo de timeout/error como `ExternalServiceException`, verificación de ausencia de PHI en `Logger`.
