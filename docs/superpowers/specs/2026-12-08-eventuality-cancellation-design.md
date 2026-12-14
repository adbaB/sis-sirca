# Especificación: Anulación / Cancelación de Eventualidades con Permiso RBAC

**Fecha:** 2026-12-08  
**Módulo:** `eventualities` (`sis-sirca`) + Panel/Detalle de Eventualidades (`sirca-front-app`)

## 1. Objetivo
Permitir que personal autorizado mediante el permiso RBAC dedicado `cancel:eventualities` pueda anular o cancelar una eventualidad desde el panel de eventualidades y su detalle clínico/administrativo antes de pasar a facturación.

## 2. Arquitectura y Flujo

```mermaid
flowchart TD
    UI["EventualitiesManager / EventualityDetailsPage\n(can('cancel:eventualities') && isCancellable)"]
    Modal["CancelEventualityModal\n(motivo obligatorio >= 3 chars)"]
    API["PATCH /eventualities/:id/cancel\nEventualityCancellationController"]
    Svc["EventualityCancellationService\n(@Transactional + pessimistic_write)"]
    Helper["eventuality-cancellation.helper.ts\nassertEventualityCancellable()"]
    Cov["CoveragePeriodService\nupdateLockedCoverageAmount()"]
    DB["PostgreSQL\neventualities -> CANCELLED\norders PENDING -> CANCELLED\nrequests PENDING -> CANCELLED\ninterconsultations OPEN -> CANCELLED"]

    UI --> Modal --> API --> Svc --> Helper
    Helper -- "Bloqueado (estado / enfermería / inventario)" --> Err["InvalidDomainOperationException (400)"]
    Helper -- "Válido" --> Cov --> DB
```

## 3. Reglas de Dominio e Invariantes
- **Permiso RBAC:** `cancel:eventualities` sembrado e asignado inicialmente solo al rol `admin`; habilitable desde Gestión de Roles.
- **Estados permitidos:** `PENDING_APPROVAL`, `DOCTOR_QUEUE`, `SCHEDULED`, `CLINIC_PROCESS`. Se bloquean `WAITING_INVOICE`, `UNDER_ADMIN_REVIEW`, `CLOSED`, `CANCELLED`, `REJECTED`.
- **Bloqueos clínicos/inventario:**
  - Órdenes de enfermería (`TreatmentApplicationOrder`) en `IN_PROGRESS` o `APPLIED`.
  - Consumos activos de inventario SIRCA (`sourceType === SIRCA_INVENTORY`, `status !== REMOVED`, `inventoryMovementId` presente y `returnedQuantity < quantity`).
- **Efectos transaccionales:**
  - Liberar `reservedCoverageAmount` via `CoveragePeriodService.updateLockedCoverageAmount`.
  - Cancelar órdenes de enfermería `PENDING`, solicitudes `PENDING` e interconsultas `PENDING`/`IN_PROGRESS`.
  - Actualizar eventualidad a `CANCELLED`, guardar `rejectionReason`, reiniciar montos reservados/deducidos a `0` y registrar `closedAt`.
- **Privacidad Cero-PHI:** Logs solo con `eventualityId` y `actorUserId`.

## 4. Descomposición de Componentes
- `src/database/migrations/1794700000000-AddCancelEventualitiesPermission.ts`
- `src/eventualities/dto/cancel-eventuality.dto.ts`
- `src/eventualities/helpers/eventuality-cancellation.helper.ts` (+ `.spec.ts`)
- `src/eventualities/services/eventuality-cancellation.service.ts` (+ `.spec.ts`)
- `src/eventualities/controllers/eventuality-cancellation.controller.ts` (+ `.spec.ts`)
- `sirca-front-app`: `eventuality-labels.helper.ts`, `useEventualities.ts`, `CancelEventualityModal.tsx`, `EventualitiesManager.tsx`, `EventualityDetailsPage.tsx`.
