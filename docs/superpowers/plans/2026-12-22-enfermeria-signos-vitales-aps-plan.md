# Plan de Implementación: Signos Vitales APS en Enfermería

**Fecha:** 2026-12-22  
**Especificación:** [2026-12-22-enfermeria-signos-vitales-aps-design.md](../specs/2026-12-22-enfermeria-signos-vitales-aps-design.md)

## Fase 1: Backend — Modelo de Datos y Helper Puro (`sis-sirca`)
1. Crear `src/nursing/entities/eventuality-vital-signs.entity.ts` con índices en FKs, `CHECK` constraints clínicos, `TIMESTAMPTZ` y `decimalTransformer`.
2. Crear migración en `src/database/migrations/` para la tabla `eventuality_vital_signs`.
3. Crear `src/nursing/helpers/vital-signs.helper.ts` (`calculateBmi`) y su test `src/nursing/helpers/vital-signs.helper.spec.ts` (TDD).

## Fase 2: Backend — DTO, Servicio, Controlador y Tests (`sis-sirca`)
4. Crear `src/nursing/dto/create-vital-signs.dto.ts` con validaciones `class-validator`, `@Transform` trim y `@ApiPropertyOptional`.
5. Crear `src/nursing/services/nursing-vital-signs.service.ts`:
   - `getApsQueue()` (incluye `APS` en `DOCTOR_QUEUE` y `APS` asignados a médico específico en atención activa, **excluyendo citas** `SCHEDULED`/`CONSULTATION`).
   - `findByEventuality(eventualityId)`.
   - `create(dto, userId)` con asignación explícita y cálculo de IMC.
6. Crear `src/nursing/controllers/nursing-vital-signs.controller.ts` (`@Controller('nursing/vital-signs')`) con `ParseUUIDPipe` y `@RequirePermissions`.
7. Registrar entidad, servicio y controlador en `src/nursing/nursing.module.ts`.
8. Crear `src/nursing/services/nursing-vital-signs.service.spec.ts`.
9. Ejecutar verificación: `npm run audit:lines`, `npm run check-types`, `npm run test`, `npm run build`.

## Fase 3: Frontend — Servicio y UI de Enfermería y Médico (`sirca-front-app`)
10. Crear `lib/services/nursing-vital-signs.service.ts` con tipos y llamadas API.
11. Crear `components/dashboard/nursing/VitalSignsModal.tsx` (formulario + IMC en vivo + historial cronológico).
12. Crear `components/dashboard/nursing/ApsVitalSignsQueue.tsx` (lista de pacientes APS en cola y asignados a médico, excluyendo citas).
13. Integrar la pestaña **"Signos Vitales (APS)"** en `NursingDashboardManager`.
14. Crear `components/dashboard/medical/VitalSignsSummaryCard.tsx` (solo lectura: última toma + historial) e integrarlo en `app/dashboard/medico/atencion/[id]/page.tsx`.
15. Ejecutar verificación de tipos/build en frontend.
