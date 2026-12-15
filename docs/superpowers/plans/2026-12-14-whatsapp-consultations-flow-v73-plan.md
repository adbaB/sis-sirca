# Plan de Implementación: WhatsApp Consultations Flow v7.3 (Agendar + Reagendar)

**Spec asociado:** [2026-12-14-whatsapp-consultations-flow-v73-design.md](../specs/2026-12-14-whatsapp-consultations-flow-v73-design.md)  
**Fecha:** 2026-12-14

---

## Fase 1: Documentación Spec-Driven
- [x] Crear `docs/superpowers/specs/2026-12-14-whatsapp-consultations-flow-v73-design.md`.
- [x] Crear `docs/superpowers/plans/2026-12-14-whatsapp-consultations-flow-v73-plan.md`.

## Fase 2: Agenda Médica, Regla 24h y Fairness Engine (`src/doctors`, `src/eventualities`)
- [x] Ampliar `DoctorScheduleService.getDoctorAvailability` con `excludeEventualityId` + test en `doctor-schedule.service.spec.ts`.
- [x] Crear `src/eventualities/helpers/consultation-reschedule.helper.ts` y `consultation-reschedule.helper.spec.ts`.
- [x] Ampliar `ConsultationFairnessService`, `consultation-fairness.interface.ts` y `consultation-fairness.dto.ts` con `excludeEventualityId` + tests en `consultation-fairness.service.spec.ts`.
- [x] Ampliar `consultation-lifecycle.dto.ts` (`RescheduleConsultationOptions`) y `EventualityConsultationLifecycleService.rescheduleConsultation` con validación 24h, anti-IDOR y Fairness para WhatsApp + tests en `eventuality-consultation-lifecycle.service.spec.ts`.

## Fase 3: WhatsApp Flow v7.3 y Orquestación Chatbot (`src/chatbot`)
- [x] Actualizar `src/chatbot/flow/consultation-flow.json` a esquema v7.3 completo (7 pantallas, `CalendarPicker`, bloques `If` de error).
- [x] Actualizar `whatsapp-flow-payload.helper.ts` (`Citas Médicas 🩺`), `flow.interface.ts` y `consultation-flow.helper.ts` + specs.
- [x] Crear `ConsultationEligibilityResolverService` + spec.
- [x] Actualizar `FetchConsultationAffiliatesHandler`, `FetchConsultationDoctorsHandler`, `FetchConsultationSlotsHandler` y crear `FetchConsultationSpecialtiesHandler` y `FetchConsultationDatesHandler` + specs.
- [x] Actualizar `MetaFlowService`, `ChatbotConsultationService` y `ChatbotModule` + specs.

## Fase 4: Validación de Esquema y Auditoría Final
- [x] Crear `src/chatbot/flow/consultation-flow.schema.spec.ts` para validar integridad del JSON v7.3.
- [x] Ejecutar `npm run check-types`, `npm run test`, `npm run build` y `npm run audit:lines`.
