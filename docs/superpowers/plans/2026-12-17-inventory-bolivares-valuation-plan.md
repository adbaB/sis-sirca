# Plan de Implementación: Costos en Bolívares, Snapshots Mensuales y Reporte Valorizado en Bs

**Spec:** [`docs/superpowers/specs/2026-12-17-inventory-bolivares-valuation-design.md`](../specs/2026-12-17-inventory-bolivares-valuation-design.md)

## Fases de Ejecución

1. **Fase 1 — Migración y Entidades (`sis-sirca`)**:
   - Crear `1795100000000-AddInventoryBolivaresAndPeriodSnapshots.ts` (columnas en Bs + tabla `inventory_period_snapshots` + backfill histórico con `"exchange_rate"."rateUsd"`).
   - Crear `InventoryPeriodSnapshot` entity y actualizar entidades existentes de inventario; registrar en `InventoryModule` y `ReportsModule`.
2. **Fase 2 — Endpoint Tasa BCV Reciente y Helpers Puros + TDD (`sis-sirca`)**:
   - Agregar `GET /exchange-rate/latest` en `ExchangeRateController`.
   - Crear `inventory-bolivares.helper.ts` + `.spec.ts` e `inventory-bolivares-tx.helper.ts`.
3. **Fase 3 — Propagación de Costos en Bs en Operaciones (`sis-sirca`)**:
   - Actualizar DTOs (`RegisterBatchEntryDto`, `InitialBatchInputDto`, `CreateInventoryAdjustmentItemDto`, `CreateInventoryVariantInputDto`, `UpdateInventoryVariantDto`).
   - Propagar `unitCostBs`, `totalCostBs` y `exchangeRate` en lotes, movimientos FEFO, transferencias, ediciones de cantidad, cambios de estado y ajustes físicos, manteniendo `InventoryStockService` <= 300 líneas y <= 5 dependencias.
4. **Fase 4 — Motor Determinístico de Snapshots Mensuales y Cron (`sis-sirca`)**:
   - Crear `inventory-period-snapshot.helper.ts` + `.spec.ts`.
   - Crear `InventoryPeriodSnapshotService` + `.spec.ts` con cálculo incremental `Snapshot(M-1) + Movimientos(M)` y *lazy catch-up* (`ensureSnapshotsUpToMonth`).
   - Crear `InventorySnapshotCron` (día 1 de cada mes a las 00:15 `America/Caracas`).
5. **Fase 5 — Reporte Valorizado en Bolívares Excel/PDF y Auditoría (`sis-sirca`)**:
   - Crear DTO, interfaz, helper puro + `.spec.ts`, generador ExcelJS (2 hojas), plantilla `inventory-valuation-bs.hbs`, servicio + `.spec.ts`, endpoints en `InventoryReportsController` y registro en `reports-system.audit-catalog.ts`.
6. **Fase 6 — Frontend (`sirca-front-app`)**:
   - Actualizar tipos, formateador de Bolívares (`Bs.`), hook `useLatestExchangeRate`, modales de entrada/lotes iniciales/variantes/ajustes, visualización de costos de lotes en `InventoryProductsList` y `InventoryBatchesList`, modal `InventoryValuationBsReportModal` y filtros en `ReportsPanel`.
7. **Fase 7 — Verificación Final**:
   - Backend: `audit:lines`, `check-types`, `check-lint`, `test`, `build`.
   - Frontend: `tsc --noEmit`, `eslint` sobre archivos tocados y `next build`.
