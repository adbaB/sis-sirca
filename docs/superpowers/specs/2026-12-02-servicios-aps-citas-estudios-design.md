# Especificación de Diseño — Ajustes de Servicios (`service_type`), Elegibilidad Estricta, APS sin Bloqueo y Flujo Unificado de Cita + Múltiples Estudios

- **Fecha:** 2026-12-02
- **Repositorios / Módulos:**
  - Backend (`c:\Users\User\Proyectos\sirca\sis-sirca`): `src/plans/`, `src/persons/`, `src/eventualities/`, `src/database/migrations/`
  - Frontend (`c:\Users\User\Proyectos\sirca\sirca-front-app`): `lib/types.ts`, `hooks/`, `components/dashboard/medical-services/`, `components/dashboard/plans/coverage/`, `components/dashboard/verification/`, `components/dashboard/medical/aps-workspace/`, `components/dashboard/eventualities/`
- **Estado:** Especificación Formal para Aprobación e Implementación

---

## 1. Contexto y Objetivos

A partir de la revisión operativa de admisión, baremos, APS y derivaciones clínicas en SIS-SIRCA, se requieren **4 ajustes integrados** de extremo a extremo (PostgreSQL, NestJS y Next.js):

1. **Búsqueda por Tipo y por Nombre/Código en Servicios Médicos (`MedicalService`):**
   - Actualmente `MedicalService` (`src/plans/entities/medical-service.entity.ts`) solo cuenta con `categoryId` (`ServiceCategory`) y no posee un clasificador tipificado (`service_type`). Además, `GET /plans/medical-services`, `GET /plans/:id/services` y `GET /persons/:id/benefits` no admiten filtros de búsqueda ni tipo en backend, y los selectores en `BeneficiaryServiceSelector.tsx`, `PlanServiceFormModal.tsx`, `PlanCoverageManager.tsx`, `BatchAddServicesModal.tsx`, `EventualityDetailsPage.tsx` y `EventualityDetailModal.tsx` carecen de búsqueda por nombre/código o filtro por tipo de servicio.
   - **Objetivo:** Incorporar la columna `service_type` (`MedicalServiceType`: `CONSULTA`, `LABORATORIO`, `IMAGEN`, `ESTUDIO_ESPECIAL`, `PROCEDIMIENTO`, `OTRO`) en `medical_services` con backfill inteligente idempotente, habilitar filtrado server-side y client-side por `search` (nombre/código), `serviceType` y `categoryId`, y actualizar todos los selectores y pantallas de catálogo/cobertura.

2. **Bloqueo Estricto de Estudios y Servicios Fuera del Plan (Admisión y Hoja de Consumo `STUDY`), Preservando Autonomía Clínica en Consulta:**
   - Hoy existen brechas puntuales:
     - `BeneficiaryServiceSelector.tsx` retorna `isBlocked: false` cuando un plan tiene `0` servicios configurados (`services.length === 0`), y no deshabilita visualmente los ítems `EXCLUDED` o `WAITING_PERIOD` en el selector.
     - `EventualityStudyService.createGeneralEventuality` y `createFromRequests` permiten crear una eventualidad `STUDY` sin ningún `medicalServiceId` cuando no se envían IDs o las órdenes provienen de texto libre.
     - `EventualityFinalizationService.updateExtractionDetails` no valida si un servicio del catálogo agregado a la hoja de consumo de un `STUDY` pertenece al plan activo del afiliado.
     - `EventualityDetailsPage.tsx` y `EventualityDetailModal.tsx` cargan todo el catálogo (`useMedicalServices()`) sin validar `usePersonBenefits` al agregar servicios a una eventualidad `STUDY`.
   - **Objetivo:** Cerrar todas estas brechas de admisión, derivación y hoja de consumo en `STUDY` (bloqueo estricto back + front cuando un servicio está fuera de plan, excluido, en carencia o el plan no tiene servicios cubiertos), **manteniendo 100% la autonomía clínica del médico** en `ApsServiceOrdersTab.tsx` y `syncPendingServiceRequests` (donde puede emitir órdenes en texto libre o cualquier servicio con badges informativos no bloqueantes).

3. **Admisión APS sin Selector de Servicio/Estudio (Cero Bloqueos por Emergencia) y Asignación Automática al Cierre:**
   - Actualmente `OperativeActionModal.tsx` incluye `'APS'` en `isServiceValidationRequired` y exige `BeneficiaryServiceSelector` obligatorio, bloqueando el ingreso APS si no se elige un servicio o si el servicio por defecto del médico está fuera de plan/excluido/en carencia. Además, `EventualitiesService.createAps` hace fallback a `doctor?.defaultMedicalServiceId` en admisión y lanza excepción si dicho servicio no es elegible.
   - **Objetivo:** Eliminar completamente el selector de servicio/estudio al ingresar una eventualidad APS en `OperativeActionModal.tsx` y suprimir el fallback en `createAps` cuando no viene `dto.medicalServiceId` (cero bloqueos en admisión APS). Al **cerrar** la consulta en `EventualityClinicalAttentionService.saveApsConsultation` (`completeConsultation: true` en eventualidad `APS`), si `eventuality.medicalServiceId` es `null` y `doctor?.defaultMedicalServiceId` existe, asignar `eventuality.medicalServiceId = doctor.defaultMedicalServiceId` **únicamente si está cubierto en el plan activo del afiliado** (`COVERED`), sin bloquear jamás el ingreso ni el cierre si no cumple o no existe.

4. **Múltiples Estudios (`medicalServiceIds[]`) y Flujo Unificado de Cita + Estudios:**
   - Actualmente `OperativeActionModal.tsx` separa `Cita / Especialista` (`APPOINTMENT`) y `Estudios / Carta Aval` (`LETTER`) en pestañas excluyentes con un selector simple (`selectedServiceId`), y `PendingServiceRequestsSection.tsx` bloquea explícitamente mezclar solicitudes `CONSULTATION` y `STUDY` (`isSingleTypeSelected`). En backend, `ScheduleConsultationDto` y `EventualityConsultationService` solo aceptan un `medicalServiceId` único y no crean una eventualidad `STUDY` hija.
   - **Objetivo:** Permitir seleccionar múltiples estudios del plan (`medicalServiceIds[]`) y unificar Cita y Estudios en un solo flujo operativo con 3 modos: **Solo Cita**, **Solo Estudios**, o **Cita + Estudios** (creando la `CONSULTATION` padre y la eventualidad `STUDY` hija vinculada por `parentEventualityId` dentro de una única transacción `@Transactional()`), tanto en `OperativeActionModal.tsx` como en `PendingServiceRequestsSection.tsx`.

> **Nota técnica crítica del repositorio:** `@nestjs/swagger` **NO** está instalado en `sis-sirca/package.json`. Por estándar del proyecto, ningún DTO nuevo o modificado debe importar `@ApiProperty` ni `@ApiPropertyOptional`; se utilizará JSDoc junto con `class-validator` y `class-transformer`.

---

## 2. Diagrama de Arquitectura y Flujos

```mermaid
flowchart TD
    subgraph P1 ["1. Catálogo Tipificado y Búsqueda (Plans + Persons)"]
        MIG["Migración 1794400000000<br/>medical_services.service_type + IDX + CHECK + backfill"] --> ENT_MS["Entity MedicalService<br/>(serviceType: MedicalServiceType)"]
        ENT_MS --> EP_MS["GET /plans/medical-services<br/>?search&serviceType&categoryId&isActive"]
        ENT_MS --> EP_PS["GET /plans/:id/services<br/>?grouped&search&serviceType&categoryId"]
        ENT_MS --> EP_BEN["GET /persons/:id/benefits<br/>?contractPersonId&search&serviceType&categoryId"]
        EP_BEN --> UI_SEL["BeneficiaryServiceSelector<br/>(single / multiple + búsqueda + bloqueo estricto)"]
    end

    subgraph P2 ["2. Flujo APS (Admisión Libre -> Cierre Inteligente)"]
        UI_APS["OperativeActionModal (Tab APS)<br/>Sin selector de servicio"] -->|"POST /eventualities/aps<br/>(sin medicalServiceId)"| SVC_APS["EventualitiesService.createAps<br/>Cero fallback a doctor.defaultMedicalServiceId<br/>Cero bloqueos por cobertura/frecuencia"]
        SVC_APS -->|"DOCTOR_QUEUE"| WORKSPACE["ApsConsultationWorkspace<br/>ApsServiceOrdersTab: texto libre + catálogo<br/>con badges no bloqueantes"]
        WORKSPACE -->|"PUT /eventualities/:id/aps-consultation<br/>completeConsultation = true"| CLOSE_APS["EventualityClinicalAttentionService<br/>+ aps-default-service.helper.ts"]
        CLOSE_APS -->|"¿doctor.defaultMedicalServiceId<br/>COVERED en plan activo?"| ASSIGN{"No bloqueante"}
        ASSIGN -->|"Sí"| SET_MS["Asigna eventuality.medicalServiceId"]
        ASSIGN -->|"No / Excluido / Carencia"| KEEP_NULL["Mantiene medicalServiceId = null<br/>Cierra consulta normalmente"]
    end

    subgraph P3 ["3. Flujo Unificado Cita / Estudios / Cita + Estudios"]
        UI_UNIFIED["OperativeActionModal (Cita y Estudios)<br/>y PendingServiceRequestsSection"] -->|"Solo Estudios"| EP_GEN["POST /eventualities/general (type=STUDY)<br/>o POST /eventualities/from-requests"]
        UI_UNIFIED -->|"Solo Cita"| EP_CONS["POST /eventualities/consultations"]
        UI_UNIFIED -->|"Cita + Estudios"| EP_CONS
        EP_CONS --> BOOK_SVC["EventualityBookingService<br/>@Transactional()"]
        BOOK_SVC -->|"1. Crea CONSULTATION"| CONS_SVC["EventualityConsultationService"]
        BOOK_SVC -->|"2. Si hay studyMedicalServiceIds o studyServiceRequestIds<br/>Crea STUDY con parentEventualityId = consultation.id"| STUDY_SVC["EventualityStudyService<br/>createStudyLinkedToConsultation"]
        STUDY_SVC -->|"Precarga múltiples filas"| DET["EventualityExtractionDetail[]"]
        EP_GEN --> STUDY_SVC
    end
```

---

## 3. Modelo de Datos y Migración Exacta (PostgreSQL & TypeORM)

### 3.1. Enum `MedicalServiceType`
Nuevo archivo `src/plans/enums/medical-service-type.enum.ts`:
```typescript
export enum MedicalServiceType {
  CONSULTA = 'CONSULTA',
  LABORATORIO = 'LABORATORIO',
  IMAGEN = 'IMAGEN',
  ESTUDIO_ESPECIAL = 'ESTUDIO_ESPECIAL',
  PROCEDIMIENTO = 'PROCEDIMIENTO',
  OTRO = 'OTRO',
}
```

### 3.2. Migración `1794400000000-AddServiceTypeToMedicalServices.ts`
- **Archivo:** `src/database/migrations/1794400000000-AddServiceTypeToMedicalServices.ts`
- **Clase:** `AddServiceTypeToMedicalServices1794400000000` (estrictamente posterior a `1794310000000-AddContractTypeToContracts.ts`).
- **SQL `up` (idempotente):**
  ```sql
  ALTER TABLE "medical_services"
    ADD COLUMN IF NOT EXISTS "service_type" VARCHAR(30) NOT NULL DEFAULT 'OTRO';

  ALTER TABLE "medical_services"
    DROP CONSTRAINT IF EXISTS "CHK_medical_services_service_type";

  ALTER TABLE "medical_services"
    ADD CONSTRAINT "CHK_medical_services_service_type"
    CHECK ("service_type" IN ('CONSULTA', 'LABORATORIO', 'IMAGEN', 'ESTUDIO_ESPECIAL', 'PROCEDIMIENTO', 'OTRO'));

  CREATE INDEX IF NOT EXISTS "IDX_medical_services_service_type"
    ON "medical_services" ("service_type");

  UPDATE "medical_services" ms
  SET "service_type" = CASE
    WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(consulta|interconsulta|telemed|aps|medicina general|pediatr|cardiolog|ginecolog|traumatolog|oftalmolog|dermatolog)'
      AND LOWER(COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) !~ '(eco|rx|rayos|tomograf|resonan|electro|ecg|holter|mapa|endoscop|laboratorio|perfil|hematolog|glicemia|orina|heces)'
      THEN 'CONSULTA'
    WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(laboratorio|hematolog|bioquim|perfil|glicemia|urea|creatinina|orina|heces|coprol|pcr|tiroid|lab)'
      THEN 'LABORATORIO'
    WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(imagen|rayos|radiolog|ecosonog|eco|ultrason|rx|mamograf|densitometr)'
      THEN 'IMAGEN'
    WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(estudio especial|tomograf|tac|resonan|rmn|endoscop|colonoscop|holter|mapa|electrocardiog|ecg|espirometr|audiometr)'
      THEN 'ESTUDIO_ESPECIAL'
    WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(procedim|curacion|curaci|sutura|nebuliz|infiltr|biopsia|cauteriz|cirug|menor)'
      THEN 'PROCEDIMIENTO'
    ELSE 'OTRO'
  END
  FROM "service_categories" sc
  WHERE ms."category_id" = sc."id"
    AND ms."service_type" = 'OTRO';
  ```
- **SQL `down`:**
  ```sql
  DROP INDEX IF EXISTS "IDX_medical_services_service_type";
  ALTER TABLE "medical_services" DROP CONSTRAINT IF EXISTS "CHK_medical_services_service_type";
  ALTER TABLE "medical_services" DROP COLUMN IF EXISTS "service_type";
  ```

### 3.3. Entidad `MedicalService` (`src/plans/entities/medical-service.entity.ts`)
- Agregar `@Index('IDX_medical_services_service_type', ['serviceType'])`.
- Agregar `@Check('CHK_medical_services_service_type', '"service_type" IN (\'CONSULTA\', \'LABORATORIO\', \'IMAGEN\', \'ESTUDIO_ESPECIAL\', \'PROCEDIMIENTO\', \'OTRO\')')`.
- Agregar columna:
  ```typescript
  @Column({
    type: 'varchar',
    length: 30,
    name: 'service_type',
    default: MedicalServiceType.OTRO,
  })
  serviceType: MedicalServiceType;
  ```

---

## 4. Diseño Backend (`sis-sirca`)

### 4.1. Módulo `plans` (`src/plans/`)
1. **DTOs (`class`, propiedades `readonly`, `@Transform` trim, CERO `@ApiProperty`):**
   - `src/plans/dto/create-medical-service.dto.ts`:
     - Añadir `@IsOptional() @IsEnum(MedicalServiceType) readonly serviceType?: MedicalServiceType;`
     - Añadir `@Transform` trim en `code`, `name`, `description`.
   - `src/plans/dto/update-medical-service.dto.ts`: hereda `serviceType?: MedicalServiceType` vía `PartialType(CreateMedicalServiceDto)`.
   - **Nuevo** `src/plans/dto/query-medical-services.dto.ts` (≤ 55 líneas):
     - Helper de sanitización `@Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value))` aplicado a **todos** los campos query string/enum/UUID opcionales (evita errores HTTP 400 bajo `ValidationPipe` cuando el frontend o un cliente envía `?search=&serviceType=&categoryId=`).
     - `readonly search?: string;` (`@IsOptional()`, `@IsString()`, `@MaxLength(100)`)
     - `readonly serviceType?: MedicalServiceType;` (`@IsOptional()`, `@IsEnum(MedicalServiceType)`)
     - `readonly categoryId?: string;` (`@IsOptional()`, `@IsUUID('4')`)
     - `readonly isActive?: boolean;` (`@IsOptional()`, boolean transform idéntico a `QueryPlanServicesDto`)
   - `src/plans/dto/query-plan-services.dto.ts`:
     - Mantener `grouped?: boolean = false`.
     - Agregar `readonly search?: string;`, `readonly serviceType?: MedicalServiceType;`, `readonly categoryId?: string;` aplicando el mismo `@Transform` que convierte cadenas vacías/espacios en `undefined`.

2. **Controladores y Servicios:**
   - `src/plans/controllers/medical-services.controller.ts`:
     - `findAll(@Query() query: QueryMedicalServicesDto)` delega en `medicalServicesService.findAll(query)`.
     - Agregar `ParseUUIDPipe` en `@Param('id', ParseUUIDPipe)` de `findOne`, `update` y `remove`.
   - `src/plans/services/medical-services.service.ts` (≤ 180 líneas, 3 dependencias):
     - `create(...)`: asignar explícitamente `serviceType: createMedicalServiceDto.serviceType ?? MedicalServiceType.OTRO` sin usar spread `...dto` en nuevas asignaciones.
     - `findAll(query?: QueryMedicalServicesDto)`:
       - Si no hay filtros definidos (`!query?.search && !query?.serviceType && !query?.categoryId && query?.isActive === undefined`), conserva `this.medicalServiceRepository.find({ relations: { category: true }, order: { name: 'ASC' } })` para retrocompatibilidad total con tests existentes.
       - Si hay al menos un filtro, usa `createQueryBuilder('ms').leftJoinAndSelect('ms.category', 'category')` con condiciones opcionales:
         - `search`: `(ms.name ILIKE :q OR ms.code ILIKE :q)`
         - `serviceType`: `ms.serviceType = :serviceType`
         - `categoryId`: `ms.categoryId = :categoryId`
         - `isActive !== undefined`: `ms.isActive = :isActive`
         - `orderBy('ms.name', 'ASC')`
     - `update(...)`: actualizar explícitamente propiedades (incluyendo `serviceType` si viene definido) sin spread inseguro.
   - **Nuevo helper puro** `src/plans/helpers/plan-service-filter.helper.ts` (≤ 90 líneas):
     - `filterAndGroupPlanServices(services: PlanService[], options: { grouped?: boolean; search?: string; serviceType?: MedicalServiceType; categoryId?: string }): PlanService[] | GroupedCategoryServices[]`
     - Filtra por `search` (`medicalService.name` / `medicalService.code` case-insensitive), `serviceType` (`medicalService.serviceType === serviceType`) y `categoryId` (`medicalService.categoryId === categoryId`), y si `grouped === true`, agrupa por categoría preservando el formato `GroupedCategoryServices[]`.
   - `src/plans/controllers/plans.controller.ts`:
     - `findServices(@Param('id', ParseUUIDPipe) id: string, @Query() query: QueryPlanServicesDto)`: si hay filtros (`query.search || query.serviceType || query.categoryId`), llama `this.planServicesService.findByPlan(id, query.grouped, { search: query.search, serviceType: query.serviceType, categoryId: query.categoryId })`; si no hay filtros, mantiene `this.planServicesService.findByPlan(id, query.grouped)`.
   - `src/plans/services/plan-services.service.ts`:
     - Extrae la lógica de agrupación inline (líneas 274–301) hacia `filterAndGroupPlanServices(...)`, **reduciendo** el tamaño de `plan-services.service.ts` de 404L a ≤ 380L sin añadir dependencias al constructor.

### 4.2. Módulo `persons` (`src/persons/`)
1. **Nuevo DTO** `src/persons/dto/query-person-benefits.dto.ts` (≤ 55 líneas, CERO `@ApiProperty`):
   - Aplicar `@Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value))` en todos los campos query opcionales para normalizar cadenas vacías/espacios a `undefined`.
   - `readonly contractPersonId?: string;` (`@IsOptional()`, `@IsUUID('4')`)
   - `readonly search?: string;` (`@IsOptional()`, `@IsString()`, `@MaxLength(100)`)
   - `readonly serviceType?: MedicalServiceType;` (`@IsOptional()`, `@IsEnum(MedicalServiceType)`)
   - `readonly categoryId?: string;` (`@IsOptional()`, `@IsUUID('4')`)
2. **DTO de respuesta** `src/persons/dto/person-benefits-response.dto.ts`:
   - Agregar `serviceType: MedicalServiceType;` en `PersonBenefitItemDto`.
3. **Nuevo helper puro** `src/persons/helpers/person-benefits-filter.helper.ts` (≤ 70 líneas):
   - `filterPersonBenefitItems(items: readonly PersonBenefitItemDto[], filters?: { search?: string; serviceType?: MedicalServiceType; categoryId?: string }): PersonBenefitItemDto[]`
   - Filtra por `search` (`medicalServiceName` o `medicalServiceCode` case-insensitive), `serviceType` y `categoryId`.
4. **Controlador y Servicio:**
   - `src/persons/controllers/persons.controller.ts`:
     - `getPersonBenefits(@Param('id', ParseUUIDPipe) id: string, @Query() query: QueryPersonBenefitsDto)` delega en `personBenefitsService.getPersonBenefits(...)`.
   - `src/persons/services/person-benefits.service.ts` (≤ 235 líneas, 4 dependencias):
     - Acepta `contractPersonIdOrQuery?: string | QueryPersonBenefitsDto` para mantener retrocompatibilidad con llamadas directas y tests existentes.
     - Incluye `serviceType: medicalService?.serviceType ?? MedicalServiceType.OTRO` en cada ítem de `services[]`.
     - Aplica `filterPersonBenefitItems(services, filters)` cuando se envían `search`, `serviceType` o `categoryId`.

### 4.3. Módulo `eventualities` (`src/eventualities/`)

#### 4.3.1. APS sin Selector al Ingreso y Asignación No-Bloqueante al Cierre
1. **Admisión (`EventualitiesService.createAps`, `src/eventualities/services/eventualities.service.ts`):**
   - Cambiar línea 1324 de:
     `const srvId = dto.medicalServiceId || doctor?.defaultMedicalServiceId || null;`
     a:
     `const srvId = dto.medicalServiceId ?? null;`
   - **Efecto:** Al ingresar una eventualidad APS desde admisión (donde `dto.medicalServiceId` se omite), **jamás** se hereda ni se valida `doctor.defaultMedicalServiceId` en admisión. Esto garantiza **cero bloqueos por emergencia** aunque se seleccione un médico cuyo servicio por defecto no esté en el plan del paciente, esté excluido, en carencia o haya agotado frecuencia. Si un consumidor API envía explícitamente `dto.medicalServiceId`, se mantiene la validación de cobertura existente.
2. **Cierre de consulta APS (`EventualityClinicalAttentionService.saveApsConsultation` + nuevo helper `src/eventualities/helpers/aps-default-service.helper.ts`):**
   - `EventualityClinicalAttentionService` mantiene exactamente **4 dependencias** en el constructor (`dataSource`, `awsService`, `eventualityOcrService`, `nursingOrdersCommandService`) y se mantiene `<= 255` líneas.
   - Crear `src/eventualities/helpers/aps-default-service.helper.ts` (≤ 75 líneas):
     - Función `tryAssignApsDefaultServiceOnClose(em: EntityManager, eventuality: Eventuality, doctor: Doctor | null): Promise<void>`:
       1. Guardas tempranas: si `eventuality.type !== EventualityType.APS`, o ya tiene `eventuality.medicalServiceId`, o `!doctor?.defaultMedicalServiceId`, retornar sin cambios.
       2. Cargar `ContractPerson` (`where: { id: eventuality.contractPersonId }`, `relations: { contract: true, plan: true, person: { plan: true } }`) — si no existe o no tiene plan activo (`effectivePlan?.id`), retornar sin cambios.
       3. Consultar en paralelo:
          - `MedicalService` (`id: doctor.defaultMedicalServiceId`)
          - `PlanService` (`planId: effectivePlan.id, medicalServiceId: doctor.defaultMedicalServiceId`)
          - `ContractPersonExclusion` (`contractPersonId: cp.id`)
       4. Evaluar con la función pura existente `evaluateServiceEligibility(...)` (`src/eventualities/helpers/service-eligibility.helper.ts`).
       5. **Solo si `evaluation.status === 'COVERED'`**, asignar `eventuality.medicalServiceId = doctor.defaultMedicalServiceId`.
       6. En cualquier otro caso (`NOT_IN_PLAN`, `EXCLUDED`, `WAITING_PERIOD`, servicio/plan inexistente), **NO lanzar excepción**, mantener `eventuality.medicalServiceId = null` y permitir el cierre normal de la consulta APS.
   - En `applyConsultationOutcomeInTx` (`src/eventualities/helpers/eventuality-clinical-persistence.helper.ts`): cuando `dto.completeConsultation === true`, invocar `await tryAssignApsDefaultServiceOnClose(em, eventuality, doctor)` antes de guardar `eventuality`.
   - En `syncPendingServiceRequests`: se mantiene 100% **sin** validación de cobertura de plan para preservar la autonomía clínica del médico al emitir órdenes (incluyendo texto libre).

#### 4.3.2. Bloqueo Estricto de Estudios Fuera del Plan y Soporte Múltiple
1. **Admisión de estudios (`EventualityStudyService`, `src/eventualities/services/eventuality-study.service.ts`):**
   - Reducir el archivo actual (260L `ALERTA` → ≤ 235L) moviendo `buildGeneralStudyRecordPayload` / `loadAndValidateStudyContext` a `eventuality-study-persistence.helper.ts` para cumplir ampliamente con `AGENTS.md`.
   - En `createGeneralEventuality`:
     - En `collectGeneralServiceIds`: deshabilitar el fallback a `doctor?.defaultMedicalServiceId` cuando `dto.type === EventualityType.STUDY || dto.type === EventualityType.APS` (solo conservarlo si `dto.type === EventualityType.CONSULTATION`). Así se cierra la brecha donde `POST /eventualities/general` con `type: STUDY` + `doctorId` heredaría el servicio por defecto del médico.
     - Si `dto.type === EventualityType.STUDY`, recolectar `rawSrvIds` (`medicalServiceIds` + `medicalServiceId`). Si `rawSrvIds.length === 0`, lanzar `InvalidDomainOperationException('Debe seleccionar al menos un estudio incluido en el plan activo del afiliado.')`.
     - Validar todos los IDs vía `validateStudyServicesAndFrequency` (`assertServiceCoveredForAffiliation` + `serviceFrequencyService.assertWithinFrequencyLimit`).
   - En `createFromRequests`:
     - Para `dto.type === EventualityType.STUDY`, recolectar `allSrvIds = [...(dto.medicalServiceIds ?? []), ...(dto.medicalServiceId ? [dto.medicalServiceId] : []), ...requests.map(r => r.medicalServiceId).filter(Boolean)]`.
     - Si `allSrvIds.length === 0`, lanzar `InvalidDomainOperationException('Debe asociar al menos un estudio incluido en el plan activo del afiliado para generar la eventualidad.')`.
     - Actualizar `buildStudyPreloadSpecs` (`src/eventualities/helpers/eventuality-study.helper.ts`) para aceptar `validatedServices: readonly MedicalService[]`:
       - Pre-cargar primero los `requests` mapeando cada uno al `MedicalService` resuelto (`req.medicalServiceId`, o el primer servicio de `validatedServices` si la orden fue texto libre).
       - Adicionalmente, para cada servicio en `validatedServices` cuyo `id` no haya quedado ya incluido por las órdenes, agregar su `StudyPreloadSpec` correspondiente en `EventualityExtractionDetail` y sumar su costo en `estimatedCost`. Así se garantiza que cuando el operador seleccione múltiples estudios en el modal de derivación, **todos** queden precargados y presupuestados.
2. **Hoja de consumo de estudios (`EventualityFinalizationService.updateExtractionDetails` + `src/eventualities/helpers/study-plan-guard.helper.ts`):**
   - Crear helper `src/eventualities/helpers/study-plan-guard.helper.ts` (≤ 65 líneas):
     - `assertStudyExtractionServicesEligible(em: EntityManager, eventuality: Eventuality, items: readonly UpdateExtractionItemDto[], prevById: ReadonlyMap<string, EventualityExtractionDetail>): Promise<void>`
     - Si `eventuality.type !== EventualityType.STUDY`, retorna inmediatamente (no altera `EMERGENCY`, `HOSPITALIZATION` ni `APS`).
     - Para cada ítem editable cuyo `status !== ExtractionStatus.REMOVED` y que porte un `medicalServiceId` nuevo o modificado (no igual a `prevById.get(it.id)?.medicalServiceId`), carga `ContractPerson` (con `contract`, `plan`, `person.plan`) y valida cada `medicalServiceId` único mediante `assertServiceCoveredForAffiliation(em, cp, srvId)`.
   - Invocar `await assertStudyExtractionServicesEligible(em, eventuality, editableDtoItems, prevById)` en `EventualityFinalizationService.updateExtractionDetails` (mantiene 4 dependencias y `<= 265L`).

#### 4.3.3. Flujo Unificado Cita + Estudios en Una Misma Transacción (`EventualityBookingService`)
1. **DTO `ScheduleConsultationDto` (`src/eventualities/dto/schedule-consultation.dto.ts` ≤ 125L) + `src/eventualities/dto/consultation-lifecycle.dto.ts` (≤ 50L):**
   - `schedule-consultation.dto.ts` tiene actualmente 126L con 4 clases; para cumplir el límite duro `AGENTS.md` de `≤ 150L` por DTO, extraer `RescheduleConsultationDto`, `CancelConsultationDto` y `FindDoctorConsultationsCalendarDto` hacia `src/eventualities/dto/consultation-lifecycle.dto.ts` y re-exportarlas desde `schedule-consultation.dto.ts` (`export { ... } from './consultation-lifecycle.dto'`) para mantener intactos todos los imports existentes.
   - Conservar todos los campos actuales de `ScheduleConsultationDto` para compatibilidad con `ConsultationAssignmentPanel` y Chatbot WhatsApp.
   - Agregar (CERO `@ApiProperty`):
     ```typescript
     /** IDs de servicios médicos de estudio a crear en una eventualidad STUDY hija vinculada */
     @IsOptional()
     @IsArray()
     @IsUUID('4', { each: true, message: 'Cada ID de estudio debe ser un UUID válido.' })
     readonly studyMedicalServiceIds?: string[];

     /** IDs de solicitudes pendientes de tipo estudio (LABORATORY, IMAGING, SPECIAL_STUDY) */
     @IsOptional()
     @IsArray()
     @IsUUID('4', { each: true, message: 'Cada ID de solicitud de estudio debe ser un UUID válido.' })
     readonly studyServiceRequestIds?: string[];

     /** Clínica o laboratorio destino para la eventualidad hija de estudios */
     @IsOptional()
     @IsString()
     @MaxLength(200)
     @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
     readonly studyClinicName?: string;

     /** Observaciones específicas para los estudios asociados */
     @IsOptional()
     @IsString()
     @MaxLength(500)
     @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
     readonly studyNotes?: string;
     ```
2. **Nuevo método en `EventualityStudyService`:** `createStudyLinkedToConsultation(...)`:
   - Firma:
     ```typescript
     async createStudyLinkedToConsultation(params: {
       readonly personId: string;
       readonly contractPersonId: string;
       readonly parentEventualityId: string;
       readonly medicalServiceIds?: readonly string[];
       readonly serviceRequestIds?: readonly string[];
       readonly clinicName?: string;
       readonly notes?: string;
       readonly admissionDate?: string;
       readonly overrideFrequencyLimit?: boolean;
       readonly frequencyOverrideReason?: string;
     }): Promise<Eventuality>
     ```
   - Ejecuta dentro de la transacción activa (`resolveQueryRunner(undefined, this.dataSource).manager`):
     - Si `params.serviceRequestIds?.length`: deduplica los IDs (`uniqueReqIds`), carga `EventualityServiceRequest[]` con `relations: { medicalService: true }`, valida `requests.length === uniqueReqIds.length` (si falta alguno lanza `EntityNotFoundException`), verifica que cada `req.personId === params.personId && req.contractPersonId === params.contractPersonId` (si no coincide lanza `InvalidDomainOperationException`), y luego ejecuta `validatePendingRequestsGroup(requests, EventualityType.STUDY)`.
     - Combina `allSrvIds = [...(params.medicalServiceIds ?? []), ...requests.map(r => r.medicalServiceId).filter(Boolean)]`. Si `allSrvIds.length === 0`, lanza `InvalidDomainOperationException`.
     - Valida cobertura de todos los estudios (`assertServiceCoveredForAffiliation`) y límites de frecuencia (`EventualityType.STUDY`) + reserva cobertura disponible en `ContractCoveragePeriod` (con `strictBalanceCheck: true` salvo `isInternalStaff`).
     - Crea la `Eventuality` hija (`type: EventualityType.STUDY`, `status: EventualityStatus.SCHEDULED`, `parentEventualityId: params.parentEventualityId`), guarda `EventualityExtractionDetail[]` por cada estudio y marca las `serviceRequestIds` de estudio como `ServiceRequestStatus.CONVERTED` apuntando a `childEventualityId = savedStudy.id`.
3. **Nuevo sub-servicio orquestador `src/eventualities/services/eventuality-booking.service.ts` (≤ 120 líneas, 3 dependencias):**
   - Constructor:
     - `private readonly dataSource: DataSource`
     - `private readonly consultationService: EventualityConsultationService` (conserva sus **5** deps intactas!)
     - `private readonly studyService: EventualityStudyService`
   - Método `@Transactional() scheduleConsultationWithOptionalStudies(dto: ScheduleConsultationDto): Promise<Eventuality>`:
     1. Llama `const consultation = await this.consultationService.scheduleConsultation(dto);` (dentro de la misma transacción ALS).
     2. Evalúa `const hasStudies = Boolean(dto.studyMedicalServiceIds?.length || dto.studyServiceRequestIds?.length);`.
     3. Si `!hasStudies`, retorna `consultation` intacto (100% retrocompatible con **Solo Cita**).
     4. Si `hasStudies`:
        - Llama `const childStudy = await this.studyService.createStudyLinkedToConsultation({ personId: dto.personId, contractPersonId: dto.contractPersonId, parentEventualityId: consultation.id, medicalServiceIds: dto.studyMedicalServiceIds, serviceRequestIds: dto.studyServiceRequestIds, clinicName: dto.studyClinicName || dto.clinicName || 'Centro de Diagnóstico / Laboratorio', notes: dto.studyNotes || dto.notes, admissionDate: dto.scheduledAt, overrideFrequencyLimit: dto.overrideFrequencyLimit, frequencyOverrideReason: dto.frequencyOverrideReason });`
        - Adjunta `consultation.childEventualities = [childStudy];` (sin asignar `childStudy.parentEventuality = consultation` para evitar ciclos JSON) y retorna `consultation`.
        - Si cualquiera de los pasos falla (cupo del médico, fairness, estudio excluido/en carencia/fuera de plan, límite de frecuencia o saldo insuficiente), `@Transactional()` revierte atómicamente tanto la `CONSULTATION` como la `STUDY` y cualquier bloqueo de saldo.
4. **Controlador y Módulo:**
   - `src/eventualities/controllers/eventuality-consultation.controller.ts` (**2 dependencias**: `bookingService`, `lifecycleService` — reemplazando `consultationService` para evitar inyecciones sin uso en ESLint):
     - `POST /eventualities/consultations` delega en `this.bookingService.scheduleConsultationWithOptionalStudies(dto)`.
   - `src/eventualities/eventualities.module.ts`: registrar y exportar `EventualityBookingService`.

---

## 5. Diseño Frontend (`sirca-front-app`)

### 5.1. Tipos y Contratos (`lib/types.ts` & Hooks)
1. **`lib/types.ts`:**
   - Agregar `MedicalServiceType = 'CONSULTA' | 'LABORATORIO' | 'IMAGEN' | 'ESTUDIO_ESPECIAL' | 'PROCEDIMIENTO' | 'OTRO'`, `MEDICAL_SERVICE_TYPE_LABELS: Record<MedicalServiceType, string>` y `MEDICAL_SERVICE_TYPE_OPTIONS: Array<{ value: MedicalServiceType; label: string }>`:
     - `CONSULTA`: `'Consulta'`
     - `LABORATORIO`: `'Laboratorio'`
     - `IMAGEN`: `'Imágenes'`
     - `ESTUDIO_ESPECIAL`: `'Estudio Especial'`
     - `PROCEDIMIENTO`: `'Procedimiento'`
     - `OTRO`: `'Otro'`
   - Agregar `serviceType?: MedicalServiceType;` a `MedicalService`, `CreateMedicalServiceDto`, `UpdateMedicalServiceDto` y `PersonBenefitItem`.
   - Agregar `medicalServiceIds?: string[];` a `CreateGeneralEventualityPayload`.
   - Agregar `studyMedicalServiceIds?: string[];`, `studyServiceRequestIds?: string[];`, `studyClinicName?: string;`, `studyNotes?: string;` a `ScheduleConsultationPayload`.
   - Agregar `contractPersonId?: string;` a `EventualityServiceRequest['eventuality']` (para respaldo en UI).
2. **`hooks/useMedicalServices.ts`:**
   - Permitir que `fetchServices(filters?: { search?: string; serviceType?: MedicalServiceType | 'ALL'; categoryId?: string; isActive?: boolean })` construya `URLSearchParams` opcionales hacia `GET /plans/medical-services` omitiendo parámetros vacíos, `undefined` o `'ALL'` (nunca enviar `serviceType=ALL`, `categoryId=` ni `search=` vacíos bajo `ValidationPipe`), manteniendo carga completa sin parámetros por defecto para no romper callers existentes.

### 5.2. Búsqueda por Tipo + Nombre/Código en Catálogo y Planes
1. **`components/dashboard/medical-services/MedicalServicesList.tsx`:**
   - Agregar filtro dropdown por `serviceType` (`ALL` + `MEDICAL_SERVICE_TYPE_OPTIONS`) junto al buscador de texto (`name`/`code`) y el filtro de categoría.
   - Mostrar badge compacto del `serviceType` (`Consulta`, `Laboratorio`, `Imágenes`, `Estudio Especial`, `Procedimiento`, `Otro`) junto al badge de categoría en cada fila.
2. **`components/dashboard/medical-services/MedicalServiceFormModal.tsx`:**
   - Agregar campo `Select` **"Tipo de Servicio"** (`MEDICAL_SERVICE_TYPE_OPTIONS`, por defecto `service?.serviceType || 'OTRO'`, con auto-sugerencia inteligente si cambia categoría en modo creación).
3. **`components/dashboard/plans/coverage/PlanCoverageManager.tsx`:**
   - Agregar selectores de **Tipo de Servicio (`serviceTypeFilter`)** y **Categoría (`categoryFilter`)** junto al input `planSearch` (`name`/`code`) y chips de límite/carencia.
4. **`components/dashboard/plans/coverage/BatchAddServicesModal.tsx`:**
   - Agregar dropdown de **Tipo de Servicio (`serviceTypeFilter`)** y **Categoría (`categoryFilter`)** junto al buscador `search` (`name`/`code`).
5. **`components/dashboard/plans/coverage/PlanServiceFormModal.tsx`:**
   - Reemplazar el `<Select>` plano de servicios disponibles por un selector buscable con input de texto (`name`/`code`) + filtro `serviceType` + filtro `categoryId` para evitar listas planas largas al agregar cobertura a un plan.

### 5.3. `BeneficiaryServiceSelector.tsx` (Búsqueda + Multi-Selección + Bloqueo Estricto)
- Actualizar `components/dashboard/verification/BeneficiaryServiceSelector.tsx` (manteniendo compatibilidad total con props actuales en modo `single` para `ConsultationAssignmentPanel.tsx`):
  - **Ergonomía de props (`single` vs `multiple`):** volver opcionales las props existentes `selectedServiceId?: string` y `onSelectService?: (serviceId: string, item?: PersonBenefitItem) => void` (default no-op / `''`) para que los llamadores en `mode="multiple"` no tengan que pasar props ficticias de modo simple.
  - **Props nuevas opcionales:**
    - `mode?: 'single' | 'multiple'` (default `'single'`)
    - `selectedServiceIds?: string[]`
    - `onSelectServiceIds?: (serviceIds: string[], items: PersonBenefitItem[]) => void`
    - `allowedServiceTypes?: MedicalServiceType[]` (ej. para filtrar por defecto estudios vs consultas sin impedir cambiar el filtro manualmente si el operador lo desea, o como filtro inicial `defaultServiceTypeFilter`)
    - `defaultServiceTypeFilter?: MedicalServiceType | 'ALL'`
  - **Controles de búsqueda y filtro integrados:**
    - Input de búsqueda por nombre o código (`name` / `code`).
    - Selector de **Tipo de Servicio** (`ALL` + tipos presentes o `MEDICAL_SERVICE_TYPE_OPTIONS`).
    - Selector de **Categoría** (`ALL` + categorías presentes en `benefits.services`).
  - **Bloqueo estricto de elegibilidad (cierra hueco de plan con 0 servicios):**
    - Añadir `'NO_PLAN_SERVICES' | 'LOADING'` a `ServiceEligibilityBlockReason`:
      - Si `loading === true && required`: `isBlocked: true, blockReason: 'LOADING'`.
      - Si `!benefits || services.length === 0 || counts.covered === 0`: cuando `required === true`, emitir `{ hasPlanServices: services.length > 0, isBlocked: true, blockReason: 'NO_PLAN_SERVICES' }` y mostrar banner rojo explícito: *"El plan no posee servicios cubiertos habilitados en el baremo. No está disponible para su uso."*
    - **Ítems no elegibles deshabilitados:**
      - En modo `single`: opciones/ítems con `status === 'EXCLUDED'` o `status === 'WAITING_PERIOD'` tienen `disabled` (no seleccionables en el selector; siguen visibles con etiqueta `[EXCLUIDO]` / `[EN CARENCIA: Xd]` para transparencia operativa).
      - En modo `multiple`: checkboxes/tarjetas con `disabled` cuando `status !== 'COVERED'`, impidiendo marcarlos. Los ítems seleccionados se muestran como chips removibles con resumen de cantidad (`N estudio(s) seleccionado(s)`).
      - Si un `doctorDefaultServiceId` pre-inyectado en modo `single` no existe en `benefits.services`, se muestra alerta `NOT_IN_PLAN` (`isBlocked: true`) y el botón de envío permanece bloqueado.

### 5.4. APS sin Selector de Servicio al Ingresar (`OperativeActionModal.tsx`)
- En `components/dashboard/verification/OperativeActionModal.tsx`:
  - **Eliminar `'APS'` de `isServiceValidationRequired`**:
    - Cuando `actionType === 'APS'`, **NO** renderizar `BeneficiaryServiceSelector`.
    - En `handleSubmit` para `'APS'`, llamar `createAps({ personId, contractPersonId, clinicName, doctorId, notes })` **sin** `medicalServiceId` (`medicalServiceId: undefined`).
    - Nunca bloquear el ingreso APS por falta de servicio o por servicio excluido/fuera de plan del médico.

### 5.5. Flujo Unificado de Cita y Estudios (`OperativeActionModal.tsx` + `PendingServiceRequestsSection.tsx`)
Para evitar archivos monolíticos en frontend, crear un subcomponente reutilizable `components/dashboard/verification/UnifiedConsultationStudyFields.tsx` que encapsule el selector de modo (`APPOINTMENT_ONLY` | `STUDY_ONLY` | `BOTH`), panel de Fairness, calendario médico, selector de servicio de consulta y selector multi-estudio.

1. **`OperativeActionModal.tsx`:**
   - **Pestañas principales (3 bloques claros):**
     1. `APS` — **Atención Primaria (APS)** (sin selector de servicio).
     2. `CARE_BOOKING` (o mantener `'APPOINTMENT'` / `'LETTER'` mapeadas internamente al flujo unificado **`Cita y Estudios`**):
        - Mantener `OperativeActionType` backward-compatible (`'APS' | 'APPOINTMENT' | 'LETTER' | 'HOME_DOCTOR' | 'HOSPITALIZATION' | 'EVENTUALITY'`):
          - Si `initialAction === 'APPOINTMENT'`, abre la pestaña unificada en sub-modo `'APPOINTMENT_ONLY'`.
          - Si `initialAction === 'LETTER'`, abre la pestaña unificada en sub-modo `'STUDY_ONLY'`.
        - Dentro de la pestaña **"Cita y Estudios"**, el operador elige con un selector segmentado:
          - **`Solo Cita`** (`APPOINTMENT_ONLY`): `ConsultationFairnessPanel` + `DoctorAvailabilityCalendarPicker` + `BeneficiaryServiceSelector` (single, `defaultServiceTypeFilter="CONSULTA"`) → `scheduleConsultation(...)`.
          - **`Solo Estudios`** (`STUDY_ONLY`): `BeneficiaryServiceSelector` (`mode="multiple"`, `selectedServiceIds`, `onSelectServiceIds`) → `createGeneralEventuality({ type: 'STUDY', medicalServiceIds: selectedStudyIds, medicalServiceId: selectedStudyIds[0], ... })`.
          - **`Cita + Estudios`** (`BOTH`): `ConsultationFairnessPanel` + `DoctorAvailabilityCalendarPicker` + `BeneficiaryServiceSelector` (single para la consulta) + `BeneficiaryServiceSelector` (`mode="multiple"` para los estudios) → una única llamada `scheduleConsultation({ ..., medicalServiceId: selectedConsultationServiceId, studyMedicalServiceIds: selectedStudyIds, studyClinicName })`.
        - En la pantalla de éxito: si `createdEventuality.childEventualities?.length > 0`, mostrar ambos correlativos (`Consulta #...` + `Estudios #...`) con botón de descarga PDF y enlace a ficha para cada uno.
     3. `HOSPITALIZATION` — **Hospitalización**.

2. **`PendingServiceRequestsSection.tsx`:**
   - **Permitir selección mixta `CONSULTATION` + `STUDY`:**
     - Actualizar la regla de agrupación:
       - `STUDY` (`LABORATORY`, `IMAGING`, `SPECIAL_STUDY`) y `CONSULTATION` **sí** se pueden seleccionar juntos en un mismo flujo.
       - Solo se bloquea si se intenta mezclar `HOSPITALIZATION` con `CONSULTATION` o `STUDY`.
     - Derivar `bookingMode`:
       - Si hay `HOSPITALIZATION` → `'HOSPITALIZATION'`.
       - Si hay `CONSULTATION` y `STUDY` → `'BOTH'`.
       - Si solo `CONSULTATION` → `'APPOINTMENT_ONLY'` (con toggle opcional *"¿Agregar estudios adicionales en el mismo acto?"* que habilita `'BOTH'`).
       - Si solo `STUDY` → `'STUDY_ONLY'`.
   - **En el modal de derivación:**
     - Si `bookingMode === 'STUDY_ONLY'`: mostrar `BeneficiaryServiceSelector` (`mode="multiple"`), pre-seleccionando automáticamente los `medicalServiceId` cubiertos de las órdenes que ya tengan coincidencia en `benefits.services` (y alertando si alguna orden es texto libre o fuera de plan para que el operador seleccione el/los estudio(s) equivalente(s) cubiertos). Al confirmar, invocar `createFromRequests({ requestIds: selectedIds, type: 'STUDY', medicalServiceIds: selectedStudyIds, medicalServiceId: selectedStudyIds[0], clinicName, notes })`.
     - Si `bookingMode === 'APPOINTMENT_ONLY'` o `'BOTH'`: mostrar `ConsultationFairnessPanel` + `DoctorAvailabilityCalendarPicker` + `BeneficiaryServiceSelector` (single para la consulta) + (si `'BOTH'` o tiene `studyRequests`) `BeneficiaryServiceSelector` (`mode="multiple"` para estudios) → validar `validateFairnessSubmission` y mapear explícitamente el payload (sin spread de `...fairnessOverride` ni cadenas vacías que violen `@IsUUID('4')`/`ValidationPipe`): `scheduleConsultation({ personId, contractPersonId, doctorId, scheduledAt, medicalServiceId: selectedConsultationServiceId || undefined, clinicName: clinicName.trim() || undefined, notes: derivationNotes.trim() || undefined, parentEventualityId: firstReq.eventualityId, serviceRequestIds: consultationRequestIds, studyServiceRequestIds: studyRequestIds, studyMedicalServiceIds: selectedStudyIds, studyClinicName: studyClinicName.trim() || undefined, bookingChannel: 'BACKOFFICE', isMedicalFollowUp: fairnessOverride.isMedicalFollowUp, overrideFairness: fairnessOverride.overrideFairness, fairnessOverrideReason: fairnessOverride.overrideFairness ? fairnessOverride.fairnessOverrideReason.trim() : undefined })`.
     - Corregir resolución de `contractPersonId` usando `firstReq?.contractPersonId || firstReq?.eventuality?.contractPersonId` (no solo `firstReq?.eventuality?.contractPersonId`).
     - En la pantalla de éxito, mostrar la consulta creada y, si existe `createdClaim.childEventualities?.[0]`, también la eventualidad hija de estudios con su PDF y enlace.

### 5.6. Autonomía Clínica (`ApsServiceOrdersTab.tsx`) vs. Hoja de Consumo (`EventualityDetailsPage.tsx` y `EventualityDetailModal.tsx`)
1. **`components/dashboard/medical/aps-workspace/ApsServiceOrdersTab.tsx`:**
   - **Mantener intactos** el input libre, los chips `FREQUENT_SERVICE_ORDERS` y el badge informativo no bloqueante (`Cubierto` / `Fuera de plan` / `Excluido` / `En carencia`).
   - En el dropdown de sugerencias del catálogo SIRCA, añadir selector/pills de `serviceType` (`Todos`, `Laboratorio`, `Imágenes`, `Est. Especial`, `Consulta`, `Procedimiento`) junto al texto libre (`name` / `code` / `category.name`).
2. **`components/dashboard/eventualities/EventualityDetailsPage.tsx` y `EventualityDetailModal.tsx`:**
   - En la tarjeta **"Agregar Servicio del Catálogo SIRCA"** (hoja de consumo):
     - Invocar `usePersonBenefits(currentEv?.personId, currentEv?.contractPersonId)`.
     - Agregar controles de **búsqueda por nombre/código** y **filtro por `serviceType`**.
     - Si `currentEv?.type === 'STUDY'`: listar únicamente los servicios presentes en `benefits.services` (los servicios fuera del plan no están disponibles para selección), y deshabilitar (`disabled`) los que estén `EXCLUDED` o `WAITING_PERIOD` mostrando el motivo en su etiqueta.
     - Si `currentEv?.type === 'EMERGENCY' || currentEv?.type === 'HOSPITALIZATION' || currentEv?.type === 'APS'`: mantener el catálogo completo buscable por nombre/código y `serviceType`, mostrando el indicador de estado de cobertura cuando esté disponible sin bloquear emergencias.

---

## 6. Cumplimiento de Reglas `AGENTS.md`

| Regla `AGENTS.md` | Estrategia de Cumplimiento en este Diseño |
| :--- | :--- |
| Servicios ≤ 250L (duro 300L) | `EventualityBookingService` (≤ 120L) separa la orquestación Cita+Estudios. `EventualityStudyService` baja de 260L a ≤ 235L extrayendo helpers a `eventuality-study-persistence.helper.ts`. `PlanServicesService` baja de 404L a ≤ 380L extrayendo `plan-service-filter.helper.ts`. `EventualityClinicalAttentionService` se mantiene ≤ 255L delegando en `aps-default-service.helper.ts`. |
| Constructor ≤ 5 dependencias | `EventualityConsultationService` permanece en **5** deps (no se toca su constructor). `EventualityClinicalAttentionService` permanece en **4** deps. `EventualityBookingService` tiene **3** deps. `EventualityConsultationController` tiene **2** deps (`bookingService`, `lifecycleService`). |
| DTOs ≤ 150L y cero `@nestjs/swagger` | `schedule-consultation.dto.ts` (≤ 125L) extrae los DTOs secundarios a `consultation-lifecycle.dto.ts` (≤ 50L). Todos los DTOs nuevos/editados (`QueryMedicalServicesDto`, `QueryPlanServicesDto`, `QueryPersonBenefitsDto`, `ScheduleConsultationDto`, `CreateMedicalServiceDto`) usan JSDoc + `class-validator`/`class-transformer` únicamente. |
| `@Transactional()` y ALS | `EventualityBookingService.scheduleConsultationWithOptionalStudies` usa `@Transactional()`, propagando el mismo `QueryRunner` por `AsyncLocalStorage` hacia `EventualityConsultationService` y `EventualityStudyService.createStudyLinkedToConsultation`. |
| Cero `any`, cero `...dto`, `ParseUUIDPipe` | Asignación explícita de campos en entidades/DTOs nuevos, tipos estrictos con `readonly`, `ParseUUIDPipe` en rutas `:id` de `MedicalServicesController`, `PlansController` y `PersonsController`. |
| Cero PHI en logs | Ningún log incluye diagnósticos CIE-10, nombres de estudios clínicos del paciente ni motivos médicos; solo IDs internos si fuera necesario. |
| TDD Red → Green | Pruebas unitarias en Vitest antes de implementar helpers (`plan-service-filter.helper.spec.ts`, `person-benefits-filter.helper.spec.ts`, `aps-default-service.helper.spec.ts`, `study-plan-guard.helper.spec.ts`) y sub-servicios (`eventuality-booking.service.spec.ts`, `eventuality-study.service.spec.ts`, `medical-services.service.spec.ts`, `person-benefits.service.spec.ts`). |

---

## 7. Checklist de Verificación y Casos de Prueba Clave

1. **Migración `1794400000000-AddServiceTypeToMedicalServices.ts`:** `up` crea columna `service_type`, constraint `CHK_medical_services_service_type`, índice `IDX_medical_services_service_type` y ejecuta backfill idempotente; `down` revierte limpiamente en orden inverso.
2. **Búsqueda por tipo + nombre/código:** `GET /plans/medical-services?search=eco&serviceType=IMAGEN`, `GET /plans/:id/services?grouped=true&serviceType=LABORATORIO&search=hem` y `GET /persons/:id/benefits?serviceType=CONSULTA&search=cardio` filtran correctamente en backend y frontend.
3. **Cierre de huecos fuera de plan:**
   - Plan con 0 servicios → `BeneficiaryServiceSelector` bloquea (`NO_PLAN_SERVICES`), no permite crear `STUDY` ni `CONSULTATION`.
   - Servicio `EXCLUDED` o `WAITING_PERIOD` → deshabilitado en UI y rechazado en backend con `InvalidDomainOperationException`.
   - `POST /eventualities/general` (`type=STUDY`) o `POST /eventualities/from-requests` (`type=STUDY`) sin servicios cubiertos → rechazado en backend.
   - `ApsServiceOrdersTab` → médico puede seguir escribiendo órdenes en texto libre o seleccionando cualquier ítem del catálogo con badge informativo sin bloqueos.
4. **APS:**
   - `OperativeActionModal` pestaña `APS` no muestra selector de servicio y permite ingresar aunque el médico tenga `defaultMedicalServiceId` fuera de plan o en carencia.
   - `createAps` sin `dto.medicalServiceId` ignora `doctor.defaultMedicalServiceId` en admisión.
   - `saveApsConsultation` con `completeConsultation: true` asigna `doctor.defaultMedicalServiceId` si está `COVERED` en el plan activo del afiliado; si no lo está, cierra la consulta con `medicalServiceId: null` sin error.
5. **Cita y Estudios unificados + Múltiples estudios:**
   - `Solo Estudios` con 2+ estudios crea 1 `STUDY` con 2+ filas en `EventualityExtractionDetail` y suma costos.
   - `Cita + Estudios` desde `OperativeActionModal` o `PendingServiceRequestsSection` (solicitudes `CONSULTATION` + `STUDY` mixtas) ejecuta atómicamente en `@Transactional()`: crea `CONSULTATION` padre + `STUDY` hija (`parentEventualityId = consultation.id`), convierte todas las órdenes respectivas, y si falla cualquier estudio (ej. saldo insuficiente o carencia), revierte también la cita.
