# Plan de Implementación: Reporte Art. 177 ISLR (SENIAT) por Almacén y Capa de Costo

**Fecha:** 2026-12-17  
**Spec de Referencia:** `docs/superpowers/specs/2026-12-17-inventory-art177-islr-bs-design.md`

---

## Fase 1 — Snapshots Mensuales por Capa de Costo (`sis-sirca`)
1. Actualizar `src/inventory/entities/inventory-period-snapshot.entity.ts` agregando `batchId`, `batchNumber`, `layerUnitCostBs`, check constraint e índice único por capa.
2. Crear migración `src/database/migrations/1795200000000-UpgradePeriodSnapshotsToCostLayers.ts`.
3. Actualizar `src/inventory/helpers/inventory-period-snapshot.helper.ts` (`normalizeBatchNumber`, `buildCostLayerKey`, `buildSnapshotKey`, `applyMovementsToOpeningState`).
4. Actualizar `src/inventory/services/inventory-period-snapshot.service.ts` para hacer `leftJoinAndSelect('m.batch', 'batch')`, borrar el mes regenerado y hacer `upsert` por capa de costo.

## Fase 2 — Lógica de Cálculo y Encabezado Fiscal Art. 177 (`sis-sirca`)
1. Crear `src/reports/helpers/inventory-valuation-bs-fiscal.helper.ts` (`resolveFiscalCompanyHeader`, `formatArt177PeriodLabels`).
2. Actualizar `src/reports/interfaces/inventory-valuation-bs-report.interface.ts`.
3. Actualizar `src/reports/helpers/inventory-valuation-bs-report.helper.ts` para agrupar por `(variantId, batchNumber, layerUnitCostBs)`, usar `alternativeCode || sku`, ordenar arrastrados vs. nuevos y poblar campos Art. 177.

## Fase 3 — Generadores Excel Art. 177 y PDF Horizontal (`sis-sirca`)
1. Actualizar `src/reports/helpers/inventory-valuation-bs-excel.helper.ts` con encabezado fiscal filas 1–4, doble encabezado filas 6–7, 15 columnas `A..O`, fórmulas vivas, resaltado de ingresos nuevos, AutoFilter, fila `TOTALES` con `SUM` y 2da pestaña de movimientos.
2. Actualizar `src/reports/services/inventory-valuation-bs-report.service.ts`.
3. Actualizar `src/pdf/templates/inventory-valuation-bs.hbs`.

## Fase 4 — Frontend (`sirca-front-app`)
1. Actualizar `components/dashboard/inventory/InventoryValuationBsReportModal.tsx`, `components/dashboard/reports/InventoryValuationBsReportFilters.tsx` y `components/dashboard/reports/ReportsPanel.tsx` con descripción Art. 177, selección por defecto del almacén principal (manteniendo opción Global) y nombre de archivo descriptivo.

## Fase 5 — Pruebas Unitarias, Calidad, Migración y Despliegue Local
1. Actualizar `inventory-period-snapshot.helper.spec.ts`, `inventory-period-snapshot.service.spec.ts`, `inventory-valuation-bs-report.helper.spec.ts`, `inventory-valuation-bs-report.service.spec.ts` y crear `inventory-valuation-bs-excel.helper.spec.ts`.
2. Detener daemons locales, ejecutar `audit:lines`, `check-types`, `check-lint`, `pnpm test`, `pnpm run build`, `migrations:run` en `sis-sirca`, y `tsc --noEmit`, `eslint`, `build` en `sirca-front-app`.
3. Reiniciar servidores locales (`3000` y `3001`).
