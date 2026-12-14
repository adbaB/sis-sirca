# Plan de Implementación: Anulación de Eventualidades (`cancel:eventualities`)

**Fecha:** 2026-12-08  
**Spec:** `docs/superpowers/specs/2026-12-08-eventuality-cancellation-design.md`

## Fases
1. **Migración RBAC:** Crear `AddCancelEventualitiesPermission1794700000000` sembrando `cancel:eventualities` en `permissions` y asignándolo únicamente al rol `admin`.
2. **Backend (TDD por seams):**
   - `CancelEventualityDto` (`reason` obligatorio, trim, 3..500 chars).
   - `eventuality-cancellation.helper.ts` + `.spec.ts` (estados pre-facturación, detección de órdenes aplicadas/en progreso y stock SIRCA sin devolver).
   - `EventualityCancellationService` + `.spec.ts` (`@Transactional()`, `pessimistic_write`, liberación de reserva, cascada de pendientes, Cero-PHI).
   - `EventualityCancellationController` + `.spec.ts` (`PATCH /eventualities/:id/cancel` con `@RequirePermissions('cancel:eventualities')`) y registro en `EventualitiesModule`.
3. **Frontend (`sirca-front-app`):**
   - `eventuality-labels.helper.ts` (`CANCELLABLE_EVENTUALITY_STATUSES`, `isCancellableEventualityStatus`).
   - `useEventualities.ts` (`cancelEventuality`).
   - `CancelEventualityModal.tsx`, `EventualitiesManager.tsx`, `EventualityDetailsPage.tsx` (protegidos con `can('cancel:eventualities')`).
4. **Verificación:** `migrations:run`, `migrations:show`, `audit:lines`, `check-types`, `check-lint`, `pnpm test`, `nest build`, `tsc --noEmit`, `eslint`, `next build`.
