# Plan de Implementación: Restricción de Servicios Excluidos, Carencia y Cobertura de Plan en Eventualidades (`APS`, `CONSULTATION`, `STUDY`)

- **Fecha**: 2026-11-16
- **Spec de Referencia**: [`docs/superpowers/specs/2026-11-16-eventuality-service-restrictions-design.md`](../specs/2026-11-16-eventuality-service-restrictions-design.md)

---

## Fases de Ejecución

### Fase 1: Documentación Spec-Driven
- [x] Especificación formal en `docs/superpowers/specs/2026-11-16-eventuality-service-restrictions-design.md`.
- [x] Plan de implementación en `docs/superpowers/plans/2026-11-16-eventuality-service-restrictions-plan.md`.

### Fase 2: Helper Puro de Elegibilidad y Guardián Transaccional (`sis-sirca`)
1. Crear `src/eventualities/helpers/service-eligibility.helper.ts` con funciones puras (`calculateAffiliationDaysElapsed`, `evaluateServiceEligibility`, `formatEligibilityRejectionMessage`) y guardián transaccional (`assertServiceCoveredForAffiliation`).
2. Crear pruebas unitarias TDD en `src/eventualities/helpers/service-eligibility.helper.spec.ts`.

### Fase 3: Endpoint de Beneficios y Validación en Eventualidades (`sis-sirca`)
1. Actualizar `src/persons/controllers/persons.controller.ts` y `src/persons/services/person-benefits.service.ts` para aceptar `contractPersonId` opcional y permisos operativos/médicos.
2. Actualizar `person-benefits.service.spec.ts`.
3. Añadir `medicalServiceId?: string` en `CreateApsDto`, `CreateGeneralEventualityDto` y `CreateFromRequestsDto` (+ `medicalServiceIds?: string[]`).
4. Integrar `assertServiceCoveredForAffiliation` en `EventualityConsultationService.scheduleConsultation` y en `EventualitiesService` (`createAps`, `createGeneralEventuality`, `createFromRequests`).
5. Agregar pruebas en `src/eventualities/services/eventuality-consultation.service.spec.ts`.

### Fase 4: Selector Reactivo y Alertas en Frontend (`sirca-front-app`)
1. Actualizar `lib/types.ts` con `PersonBenefitsResponse`, `PersonBenefitItem` y `medicalServiceId` en payloads.
2. Crear `hooks/usePersonBenefits.ts`.
3. Crear `components/dashboard/verification/BeneficiaryServiceSelector.tsx`.
4. Integrar en `OperativeActionModal.tsx`, `ConsultationAssignmentPanel.tsx` y `PendingServiceRequestsSection.tsx`.

### Fase 5: Verificación
- En `sis-sirca`: `npm run check-types` y `npx vitest run src/eventualities/helpers/service-eligibility.helper.spec.ts src/eventualities/services/eventuality-consultation.service.spec.ts src/persons/services/person-benefits.service.spec.ts src/persons/controllers/persons.controller.spec.ts`.
- En `sirca-front-app`: `npx tsc --noEmit`.
