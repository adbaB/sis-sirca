# Especificación de Diseño: Restricción de Servicios Excluidos, Carencia y Cobertura de Plan en Eventualidades (`APS`, `CONSULTATION`, `STUDY`)

- **Fecha**: 2026-11-16
- **Módulos Afectados**: `src/eventualities`, `src/persons` (`sis-sirca`) y `sirca-front-app` (`hooks`, `components/dashboard/verification`, `components/dashboard/payments`)
- **Estado**: Aprobado

---

## 1. Contexto y Objetivos

El sistema ya cuenta con el modelo de exclusiones médicas por afiliado ([`ContractPersonExclusion`](../../../src/contracts/entities/contract-person-exclusion.entity.ts)) y con el evaluador de beneficios del afiliado ([`PersonBenefitsService`](../../../src/persons/services/person-benefits.service.ts)), pero los flujos de apertura y derivación de eventualidades (`APS`, `CONSULTATION`, `STUDY`) aún no validaban si el servicio médico solicitado está cubierto, excluido o en período de carencia.

### Objetivos
1. **Validación Estricta en Backend (Bloqueo Duro)**: Impedir mediante `InvalidDomainOperationException` (HTTP 400) la apertura o derivación de eventualidades (`createAps`, `scheduleConsultation`, `createGeneralEventuality`, `createFromRequests`) cuando el servicio médico asociado:
   - No pertenece al plan del afiliado (`NOT_IN_PLAN`),
   - Está excluido de forma directa (`medicalServiceId`) o por categoría (`serviceCategoryId`) en `contract_person_exclusions` (`EXCLUDED`), o
   - Se encuentra en período de carencia según la fecha de afiliación (`WAITING_PERIOD`).
2. **Evaluación Centralizada y Sin Duplicación**: Extraer la lógica pura de evaluación a `service-eligibility.helper.ts` con pruebas unitarias TDD en Vitest, sin incrementar el conteo de dependencias de los constructores existentes.
3. **Preservar Autonomía Clínica en Consulta APS**: El médico tratante en `ApsConsultationWorkspace` continúa pudiendo prescribir e indicar órdenes de servicio (`EventualityServiceRequest`) libremente como criterio clínico; la restricción de cobertura se aplica cuando Operaciones intenta aperturar o derivar el siniestro.
4. **Visibilidad Preventiva y Bloqueo en Frontend**: Consumir `GET /persons/:id/benefits?contractPersonId=...` desde `OperativeActionModal`, `ConsultationAssignmentPanel` y `PendingServiceRequestsSection` mediante un selector reutilizable (`BeneficiaryServiceSelector.tsx`) que pre-selecciona el servicio del médico, muestra alertas claras y bloquea el envío si el servicio no está en estado `COVERED`.

---

## 2. Arquitectura y Flujo de Validación

```mermaid
flowchart TD
    subgraph Frontend ["Frontend (sirca-front-app)"]
        UI_MOD["OperativeActionModal.tsx<br/>(APS, Cita, Estudios)"]
        UI_CON["ConsultationAssignmentPanel.tsx<br/>(Asignación de Consultas)"]
        UI_REQ["PendingServiceRequestsSection.tsx<br/>(Derivación de Órdenes APS)"]
        COMP_SEL["BeneficiaryServiceSelector.tsx<br/>• Lista servicios del plan<br/>• Pre-selecciona defaultMedicalServiceId del médico<br/>• Bloquea si EXCLUDED / WAITING_PERIOD / NOT_IN_PLAN"]
    end

    subgraph Backend ["Backend (sis-sirca)"]
        EP_BEN["GET /persons/:id/benefits?contractPersonId=..."]
        EP_APS["POST /eventualities/aps"]
        EP_CON["POST /eventualities/consultations"]
        EP_GEN["POST /eventualities/general (STUDY)"]
        EP_REQ["POST /eventualities/from-requests"]
        GUARD["assertServiceCoveredForAffiliation(em, cp, medicalServiceId)"]
        HELPER["service-eligibility.helper.ts<br/>(Puro + TDD)"]
    end

    UI_MOD & UI_CON & UI_REQ --> COMP_SEL
    COMP_SEL -->|Consulta estado de cobertura| EP_BEN
    EP_BEN --> HELPER
    EP_APS & EP_CON & EP_GEN & EP_REQ --> GUARD
    GUARD --> HELPER
```

---

## 3. Reglas de Evaluación de Elegibilidad de Servicio

Dado un `medicalServiceId`, la afiliación (`ContractPerson`), su plan efectivo (`cp.plan ?? cp.person?.plan`), la configuración `PlanService`, las exclusiones activas (`ContractPersonExclusion[]`) y los días transcurridos desde `cp.affiliationDate ?? cp.contract?.affiliationDate`:

1. **`NOT_IN_PLAN`**: No existe registro activo en `plan_services` para `(effectivePlan.id, medicalServiceId)` → Rechaza con:
   *"El servicio médico '[Nombre]' no se encuentra incluido en el plan '[Plan]' del afiliado."*
2. **`EXCLUDED`** (Precedencia sobre carencia): Existe un registro activo en `contract_person_exclusions` donde `ex.medicalServiceId === medicalServiceId` o `ex.serviceCategoryId === medicalService.categoryId` → Rechaza con:
   *"El servicio '[Nombre]' se encuentra EXCLUIDO para este afiliado. Motivo: [reason]."*
3. **`WAITING_PERIOD`**: `affiliationDaysElapsed < planService.waitingPeriodDays` → Rechaza con:
   *"El servicio '[Nombre]' se encuentra en período de carencia (restan X días; disponible a partir del YYYY-MM-DD)."*
4. **`COVERED`**: El servicio está habilitado para ser aperturado/agendado y se retorna su entidad `MedicalService`.

---

## 4. Descomposición de Componentes

### 4.1. Backend (`sis-sirca`)
- **`src/eventualities/helpers/service-eligibility.helper.ts`** (`<= 180 líneas`):
  - `calculateAffiliationDaysElapsed(affiliationDate, now?)`
  - `evaluateServiceEligibility(params)` → Unión discriminada `ServiceEligibilityEvaluation`
  - `formatEligibilityRejectionMessage(evalResult)`
  - `assertServiceCoveredForAffiliation(em, cp, medicalServiceId)`
- **`src/eventualities/helpers/service-eligibility.helper.spec.ts`** (`<= 220 líneas`):
  - Suite Vitest cubriendo los 4 estados, precedencia de exclusiones sobre carencia, exclusión por categoría vs servicio directo y errores de entidad no encontrada o plan faltante.
- **`src/persons/controllers/persons.controller.ts` & `src/persons/services/person-benefits.service.ts`**:
  - Soporte opcional de `@Query('contractPersonId')` en `GET /persons/:id/benefits` y ampliación de `@RequirePermissions` para los roles operativos y médicos que aperturan eventualidades.
- **`src/eventualities/dto/`**:
  - `CreateApsDto`, `CreateGeneralEventualityDto` y `CreateFromRequestsDto` incorporan `medicalServiceId?: string` (y `medicalServiceIds?: string[]` en `CreateFromRequestsDto`).
- **`src/eventualities/services/eventuality-consultation.service.ts` & `eventualities.service.ts`**:
  - Invocan `assertServiceCoveredForAffiliation` dentro de la transacción activa cuando existe un `medicalServiceId` resuelto (explícito en DTO, `doctor.defaultMedicalServiceId` o proveniente de `EventualityServiceRequest`).

### 4.2. Frontend (`sirca-front-app`)
- **`hooks/usePersonBenefits.ts`** (`<= 90 líneas`): Hook tipado para consultar `GET /persons/:id/benefits?contractPersonId=...`.
- **`components/dashboard/verification/BeneficiaryServiceSelector.tsx`** (`<= 220 líneas`):
  - Selector de servicios del plan del afiliado con indicadores de estado (`COVERED`, `WAITING_PERIOD`, `EXCLUDED`, `NOT_IN_PLAN`).
  - Auto-sincronización cuando cambia el `defaultMedicalServiceId` del médico seleccionado.
  - Banners informativos de bloqueo y resumen de cobertura.
- **Integración en Flujos Operativos**:
  - `OperativeActionModal.tsx` (APS, Cita y Estudios/Carta Aval).
  - `ConsultationAssignmentPanel.tsx` (Agendamiento de consultas).
  - `PendingServiceRequestsSection.tsx` (Conversión/derivación de órdenes APS).

---

## 5. Manejo de Errores y Verificación
- **Excepciones**: `EntityNotFoundException` cuando el servicio médico no existe y `InvalidDomainOperationException` cuando el servicio está fuera del plan, excluido o en período de carencia.
- **Privacidad**: Sin datos clínicos sensibles (PHI) ni cédulas en logs.
- **Verificación**:
  - `npm run check-types` y `npx vitest run` en `sis-sirca`.
  - `npx tsc --noEmit` en `sirca-front-app`.
