# Plan de Implementación — Gestión Multi-Almacén de Inventario Médico

- **Fecha:** 2026-12-15
- **Especificación de Diseño:** [`2026-12-15-multi-warehouse-inventory-design.md`](../specs/2026-12-15-multi-warehouse-inventory-design.md)
- **Repositorios / Worktrees (`gestion_almacenes_alimentarios`):**
  - Backend: `sis-sirca`
  - Frontend: `sirca-front-app`

---

## Reglas No Negociables (`AGENTS.md`)

- Archivos nuevos o modificados en `sis-sirca/src/`: ≤ 200 líneas recomendadas para servicios (límite duro 300), ≤ 150 recomendadas para controladores (límite duro 250).
- Dependencias en constructor: ≤ 4 recomendadas (límite duro **5**). Proteger explícitamente `InventoryStockService`, `InventoryProductsService`, `EventualityInventoryService` y `NursingTreatmentExecutionService` usando helpers transaccionales sobre `EntityManager` (`inventory-warehouse-tx.helper.ts`) para no superar 5 dependencias.
- Prohibido `@Inject(REQUEST)`. Usar `@Transactional()` + `resolveQueryRunner`.
- `@nestjs/swagger` **no** está instalado en `sis-sirca`: cero decoradores `@ApiProperty` / `@ApiPropertyOptional`. Todos los DTOs deben ser `class` con `readonly`, `@Transform` trim y `class-validator`; consultas paginadas extienden `PaginationQueryDto`.
- Cero `any`, cero spread de DTOs (`...dto`), relaciones TypeORM en sintaxis de objeto (`relations: { ... }`), cero `console.log` y cero PHI en logs.
- Ciclo **TDD (Red → Green)** en helpers puros y sub-servicios de dominio (`pnpm test` con Vitest).

---

## Fase 1: Migración PostgreSQL y Entidades TypeORM (`sis-sirca`)

1. Crear migración `src/database/migrations/1794900000000-CreateInventoryWarehousesAndTransfers.ts` (`CreateInventoryWarehousesAndTransfers1794900000000`):
   - Crear tabla `inventory_warehouses` con índices únicos parciales `UQ_inv_warehouses_code_active` y `UQ_inv_warehouses_single_default`.
   - Sembrar `Almacén Principal` (`ALM-PRINCIPAL`: `is_default = true`, `allows_dispatch = true`, `allows_treatment_application = false`) y `Almacén de Enfermería` (`ALM-ENFERMERIA`: `is_default = false`, `allows_dispatch = false`, `allows_treatment_application = true`).
   - Crear tablas `inventory_transfers` e `inventory_transfer_items` con sus FKs, índices y constraints `CHECK`.
   - Agregar `warehouse_id` a `inventory_batches`, `inventory_movements` e `inventory_adjustment_documents` realizando backfill seguro hacia `ALM-PRINCIPAL` antes de aplicar `NOT NULL`, más `IDX_inv_batches_wh_variant_status`.
   - Agregar `transfer_id` y actualizar `CHK_inv_movements_type` en `inventory_movements` para incluir `TRANSFER_OUT` y `TRANSFER_IN`.
   - Agregar `warehouse_id` nullable en `treatment_application_orders` (`FK_tao_warehouse`, `IDX_tao_warehouse_id`).
   - Sembrar permisos `manage:inventory-warehouses` y `transfer:inventory` (asignados a `admin`) y roles **`Gestor de Inventario`** y **`Operador de Transferencias`** con sus permisos en `role_permissions`.
   - Implementar `down()` reversible en orden inverso estricto de dependencias.
2. Crear entidades en `src/inventory/entities/`:
   - `inventory-warehouse.entity.ts` (`InventoryWarehouse`)
   - `inventory-transfer.entity.ts` (`InventoryTransfer`)
   - `inventory-transfer-item.entity.ts` (`InventoryTransferItem`)
3. Actualizar entidades existentes:
   - `inventory-batch.entity.ts`, `inventory-movement.entity.ts` (`InventoryMovementType.TRANSFER_OUT`, `TRANSFER_IN`), `inventory-adjustment-document.entity.ts` y `src/nursing/entities/treatment-application-order.entity.ts`.
4. Registrar las nuevas entidades en `InventoryModule` (`TypeOrmModule.forFeature([...])`) y asegurar acceso de `InventoryWarehouse` / `Role` donde corresponda.
5. **Verificación de Fase 1:** `pnpm run check-types`.

---

## Fase 2: Helpers Puros Multi-Almacén y Transferencias (`sis-sirca`, TDD)

1. `src/inventory/helpers/inventory-warehouse.helper.ts` + `inventory-warehouse.helper.spec.ts`:
   - `assertWarehouseAllowsCapability`, `assertWarehouseCanBeDeactivated`, `resolveEffectiveVariantScope` (forzado de `TREATMENT_APPLICATION` cuando `!userHasReadInventory`).
2. `src/inventory/helpers/inventory-warehouse-stock.helper.ts` + `inventory-warehouse-stock.helper.spec.ts`:
   - `computeVariantStockInWarehouse`, `computeWarehouseStockBreakdown`, `filterAndComputeWarehouseKpis`.
3. `src/inventory/helpers/inventory-transfer.helper.ts` + `inventory-transfer.helper.spec.ts`:
   - `validateTransferRequest`, `buildTransferBatchClonePayload`, `summarizeTransferItems`.
4. `src/inventory/helpers/inventory-warehouse-tx.helper.ts`:
   - `resolveWarehouseInTx`, `resolveCapableWarehouseInTx`, `computeVariantWarehouseStockInTx`.
5. **Verificación de Fase 2:** `pnpm test src/inventory/helpers`.

---

## Fase 3: CRUD de Almacenes y Capacidades (`sis-sirca`, TDD)

1. Crear DTOs en `src/inventory/dto/`:
   - `create-inventory-warehouse.dto.ts`, `update-inventory-warehouse.dto.ts`, `query-inventory-warehouses.dto.ts`.
2. Crear `src/inventory/services/inventory-warehouses.service.ts` + `inventory-warehouses.service.spec.ts` (≤ 200 líneas):
   - CRUD completo, conmutación atómica de `isDefault`, protección contra desactivar/eliminar almacén default o con stock activo.
3. Crear `src/inventory/controllers/inventory-warehouses.controller.ts` (≤ 100 líneas) con `@Controller('inventory')`, `ParseUUIDPipe` y `@RequirePermissions(...)`.
4. Registrar controlador y servicio en `InventoryModule`.
5. **Verificación de Fase 3:** `pnpm test src/inventory/services/inventory-warehouses.service.spec.ts` y `pnpm run check-types`.

---

## Fase 4: Adaptación Multi-Almacén de Stock, Lotes, Kardex, Productos y Ajustes (`sis-sirca`, TDD)

1. Actualizar DTOs:
   - `inventory-stock.dto.ts`, `create-initial-batch.dto.ts`, `create-inventory-adjustment.dto.ts`, `query-inventory.dto.ts`, `query-inventory-movements.dto.ts`, `query-inventory-adjustments.dto.ts`.
2. Actualizar `inventory-payload.helper.ts`, `inventory-batch-operations.helper.ts`, `inventory-stock-tx.helper.ts` y `inventory-available-variant.helper.ts` (búsqueda de lote por `(variantId, warehouseId, batchNumber)`, carga de lotes por `warehouseId`, cálculo de `stockAvailable` sobre almacenes permitidos).
3. Actualizar `InventoryStockService` (`<= 5` deps, `<= 290` líneas):
   - `registerBatchEntry`, `registerStockExit` (exigiendo `allowsDispatch` para `EXIT_EVENTUALITY`/`EXIT_DISPENSATION`), `deductStockFefoWithinTransaction`, `updateBatchStatus`, `updateBatchQuantity` + pruebas en `inventory-stock.service.spec.ts`.
4. Actualizar `InventoryStockQueryService` + `inventory-stock-query.service.spec.ts`:
   - Filtros por `warehouseId` en lotes, Kardex y KPIs.
   - `findAvailableVariants(query, user)`: consultar permisos del `roleId` del usuario y forzar `allowsTreatmentApplication = true` cuando el usuario no tenga `read:inventory` (Médicos APS y Enfermería).
5. Actualizar `InventoryStockController` (pasar `@CurrentUser()` a `findAvailableVariants` y `@Query('warehouseId')` en `findBatches`), `InventoryProductsController` (`warehouseId` en `getKpis`), `InventoryProductsService` (desglose `warehouseStocks` y filtro `warehouseId`), `InventoryAdjustmentsService` e `InventoryAdjustmentsQueryService` (ajustes por `warehouseId`).
6. **Verificación de Fase 4:** `pnpm test src/inventory`.

---

## Fase 5: Transferencias Atómicas entre Almacenes y Comprobante PDF (`sis-sirca`, TDD)

1. Crear DTOs `create-inventory-transfer.dto.ts` y `query-inventory-transfers.dto.ts` (extendiendo `PaginationQueryDto`).
2. Crear `InventoryTransfersQueryService` (≤ 120 líneas) e `InventoryTransfersService` + `inventory-transfers.service.spec.ts` (≤ 220 líneas, ≤ 4 deps):
   - Generación secuencial `TRF-YYYY-NNNN`, locks ordenados, descuento FEFO o por `sourceBatchId`, recarga/clonado de lote en destino, movimientos `TRANSFER_OUT` / `TRANSFER_IN` con `stockBefore`/`stockAfter` del respectivo almacén, `variant.currentStock` consolidado sin alteración.
3. Crear `InventoryTransfersController` (≤ 80 líneas) y registrarlo en `InventoryModule` antes de rutas wildcard.
4. Crear plantilla `src/pdf/templates/inventory-transfer.hbs`, agregar `generateTransferPdf` en `InventoryPdfService` y actualizar `src/pdf/templates/inventory-adjustment.hbs` + `generateAdjustmentPdf` para mostrar el almacén.
5. **Verificación de Fase 5:** `pnpm test src/inventory/services/inventory-transfers.service.spec.ts` y `pnpm run check-types`.

---

## Fase 6: Integración en Eventualidades, Enfermería y Reporte Consolidado (`sis-sirca`, TDD)

1. **Eventualidades (`src/eventualities/`):**
   - Agregar `warehouseId?` en `DispatchEventualityInventoryDto`.
   - Actualizar `EventualityInventoryService` (+ `.spec.ts`) para validar `allowsDispatch = true` mediante `resolveCapableWarehouseInTx` y pasar `warehouseId` a `deductStockFefoWithinTransaction`.
   - Actualizar `eventuality-inventory-tx.helper.ts` para que `returnToInventory` restaure en el lote y `warehouseId` original del movimiento de despacho.
2. **Enfermería (`src/nursing/`):**
   - Agregar `warehouseId?` en `ExecuteTreatmentOrderDto`.
   - Actualizar `NursingTreatmentExecutionService` (+ `.spec.ts`) y `nursing-execution-items.helper.ts` para validar `allowsTreatmentApplication = true` mediante `resolveCapableWarehouseInTx`, persistir `order.warehouseId` y descontar medicamentos/materiales exclusivamente de ese almacén.
3. **Reportes Consolidados (`src/reports/`):**
   - Agregar `warehouseId?` en `InventoryConsolidatedQueryDto` y `InventoryWarehouse` en `ReportsModule`.
   - Actualizar `InventoryConsolidatedReportService` (+ `.spec.ts`), `inventory-consolidated-report.helper.ts`, `inventory-consolidated-kardex.helper.ts`, `inventory-consolidated-pdf.helper.ts`, `inventory-report-excel.helper.ts` y `inventory-consolidated.hbs` para filtrar por almacén y mostrar columna de almacén.
4. **Verificación de Fase 6:** `pnpm test src/eventualities src/nursing src/reports` y `pnpm run audit:lines`.

---

## Fase 7: Frontend — Tipos, Hooks, Selector Global, Pestañas de Almacenes y Transferencias (`sirca-front-app`)

1. Actualizar `lib/types.ts` con tipos e interfaces de almacenes, `WarehouseStockSummary`, transferencias y filtros `warehouseId` / `capability`.
2. Crear `hooks/useInventoryWarehouses.ts` y `hooks/useInventoryTransfers.ts`.
3. Actualizar `hooks/useInventory.ts` con `selectedWarehouseId` y recarga filtrada de catálogo, lotes, Kardex, ajustes y KPIs.
4. Actualizar `InventoryManager.tsx`:
   - Barra superior selectora de almacén (`Todos` + pills por almacén activo).
   - Pestañas **`Transferencias`** y **`Almacenes`** protegidas con `<Can>`.
5. Crear componentes:
   - `InventoryWarehousesList.tsx` e `InventoryWarehouseFormModal.tsx` (switches de `Permite despachar`, `Permite aplicar tratamientos`, `Almacén principal/por defecto` y estado activo).
   - `InventoryTransfersList.tsx` e `InventoryTransferModal.tsx` (origen, destino, búsqueda de variantes disponibles en el almacén origen, FEFO o lote específico, descarga de comprobante PDF).
6. Actualizar `InventoryProductsList.tsx`, `InventoryBatchesList.tsx`, `InventoryMovementsList.tsx` e `InventoryAdjustmentsList.tsx` para mostrar desglose/badges de almacén y tipos `TRANSFER_OUT` / `TRANSFER_IN`.

---

## Fase 8: Frontend — Modales Operativos, Enfermería, Médicos APS y Reporte Consolidado (`sirca-front-app`)

1. Actualizar `InventoryVariantPicker.tsx` para aceptar `warehouseId?: string` y `capability?: 'DISPATCH' | 'TREATMENT_APPLICATION'`.
2. Actualizar modales de inventario:
   - `InventoryBatchEntryModal.tsx` e `InitialBatchesEditor.tsx` (selector de almacén destino, default marcado).
   - `InventoryStockExitModal.tsx` (selector de almacén origen; filtrado a `DISPATCH` en dispensación/eventualidad).
   - `InventoryAdjustmentModal.tsx` (selector de almacén y stock teórico del almacén elegido).
3. Actualizar `EventualityInventoryDispatchModal.tsx`:
   - Cargar almacenes con `capability=DISPATCH`; auto-seleccionar si hay 1, exigir selección si hay > 1, mostrar alerta bloqueante si hay 0; propagar `warehouseId` al picker y al submit.
4. Actualizar `NursingOrderExecutionModal.tsx`:
   - Cargar almacenes con `capability=TREATMENT_APPLICATION`; auto-seleccionar si hay 1, mostrar selector si hay > 1, alerta si hay 0; mostrar stock real del almacén seleccionado y enviarlo al backend.
5. Actualizar `ApsPrescriptionTab.tsx` y `CreateTreatmentOrderModal.tsx`:
   - Pasar `capability="TREATMENT_APPLICATION"` al `InventoryVariantPicker` y a `/inventory/variants/available` para que el médico consulte exclusivamente el stock habilitado para tratamientos de enfermería.
6. Actualizar `InventoryConsolidatedReportFilters.tsx` / `InventoryConsolidatedReportModal.tsx` con filtro opcional de almacén para PDF y Excel.

---

## Fase 9: Auditoría de Calidad y Verificación Integral

1. **Backend (`sis-sirca`):**
   - `pnpm run audit:lines` (cero archivos editados/nuevos por encima de límites `AGENTS.md`).
   - `pnpm run check-types`
   - `pnpm run check-lint`
   - `pnpm test` (toda la suite Vitest en verde).
   - `pnpm run build`
2. **Frontend (`sirca-front-app`):**
   - `npx tsc --noEmit`
   - `pnpm run lint`
   - `pnpm run build`
