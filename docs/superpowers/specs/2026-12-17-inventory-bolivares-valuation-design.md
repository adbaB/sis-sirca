# Diseño: Costos por Lote en Bolívares (Bs), Snapshots Mensuales y Reporte Valorizado en Bolívares

**Fecha:** 2026-12-17  
**Módulos afectados:** `inventory`, `exchange-rate`, `reports`, `pdf`, `audit-logs`, `sirca-front-app` (`inventory`, `reports`)

---

## 1. Objetivos y Requisitos Funcionales

1. **Costo por lote explícito y visible**:
   - Cada lote (`inventory_batches`) almacena su costo unitario en USD (`unit_cost`) y en Bolívares (`unit_cost_bs`), junto con la tasa BCV aplicada (`exchange_rate`).
   - En la vista de Productos/Variantes (`InventoryProductsList`) y de Lotes (`InventoryBatchesList`), al expandir un producto o revisar su stock se muestra el costo real de los lotes activos (en USD y Bs, o el rango min–máx cuando haya múltiples lotes con costos distintos) además del precio/costo en Bolívares.
2. **Registro bidireccional USD / Bolívares (con Tasa BCV)**:
   - Se agrega `GET /exchange-rate/latest` respaldado por `getLatestExchangeRateOnOrBefore(...)` para obtener la tasa BCV más reciente incluso fines de semana o feriados.
   - Al registrar lotes iniciales, compras/entradas de lote o ajustes positivos nuevos, el usuario puede ingresar el costo en USD (convirtiendo automáticamente a Bs con la tasa BCV editable) o en Bolívares directo (`unitCostBs` / `costPerBoxBs`).
   - Al egresar mercancía por FEFO, transferir entre almacenes, ajustar o editar cantidades, cada movimiento congela históricamente `unit_cost_bs`, `total_cost_bs` y `exchange_rate` del lote afectado.
3. **Saldo Inicial Escalable (`inventory_period_snapshots`)**:
   - En lugar de escanear todo el historial de movimientos desde el origen de los tiempos en cada reporte, se persisten cierres mensuales determinísticos por `(period_month, warehouse_id, variant_id)` con intervalos semiabiertos estrictos en `America/Caracas`.
   - Un cron mensual (`0 15 0 1 * *`, `America/Caracas`) genera automáticamente el cierre del mes terminado como `Snapshot(M - 1) + Movimientos(M)` (nunca fotografiando `current_stock` en vivo).
   - Un mecanismo de *lazy catch-up* (`ensureSnapshotsUpToMonth`) garantiza que, si el servidor estuvo apagado o es la primera ejecución tras migrar, cualquier mes cerrado faltante previo al rango solicitado se calcula y guarda en cadena de forma idempotente (`ON CONFLICT`).
4. **Reporte Dedicado: Inventario Valorizado en Bolívares (Excel y PDF)**:
   - Endpoints: `GET /reports/inventory/valuation-bs/excel` y `GET /reports/inventory/valuation-bs/pdf`, registrados en `reports-system.audit-catalog.ts`.
   - Parámetros: `startDate`, `endDate`, `warehouseId` (opcional), `productType` (opcional), `categoryId` (opcional).
   - Muestra por cada variante: `Saldo Inicial (Cant. y Bs)`, `Entradas del Rango (Cant. y Bs)`, `Salidas del Rango (Cant. y Bs)`, `Saldo Final / Costo Total del Inventario (Cant., Costo Unit. Bs y Total Bs)`, más totales consolidados.
   - En vista **Global (todos los almacenes)** las transferencias internas (`TRANSFER_IN` / `TRANSFER_OUT`) se excluyen del flujo neto externo (neto = 0) para no inflar entradas ni salidas en Bs; al filtrar **un almacén específico**, cuentan como entradas/salidas de ese almacén.

---

## 2. Arquitectura General

```mermaid
flowchart LR
    subgraph DailyOps["Operación Diaria"]
        ENTRY["Entrada / Lote Inicial / Ajuste (+)"] -->|Consulta tasa BCV| ER["ExchangeRateService"]
        ENTRY -->|Guarda unit_cost, unit_cost_bs, exchange_rate| BATCH[("inventory_batches")]
        BATCH -->|FEFO / Transferencia congela Bs histórico| MOV[("inventory_movements\n(append-only)")]
    end

    subgraph Snapshots["Motor Determinístico de Cierres"]
        CRON["Cron Día 1 · 00:15 Caracas"] --> SNAP_SVC["InventoryPeriodSnapshotService"]
        MOV --> SNAP_SVC
        SNAP_SVC -->|Snapshot(M-1) + Movimientos(M)| SNAP[("inventory_period_snapshots")]
    end

    subgraph Reporting["Reporte Valorizado en Bolívares"]
        CTRL["InventoryReportsController\nGET /reports/inventory/valuation-bs/{excel|pdf}"] --> RPT["InventoryValuationBsReportService"]
        RPT -->|ensureSnapshotsUpToMonth| SNAP_SVC
        SNAP -->|Saldo al cierre mes previo| RPT
        MOV -->|Delta + Movimientos en rango| RPT
        RPT --> FILES["Excel (.xlsx, 2 hojas) / PDF"]
    end
```

---

## 3. Cambios de Esquema PostgreSQL y Backfill

Migración `1795100000000-AddInventoryBolivaresAndPeriodSnapshots.ts`:

1. **`inventory_batches`**: `unit_cost_bs NUMERIC(14,2) DEFAULT 0 CHECK >= 0`, `exchange_rate NUMERIC(12,4) NULL CHECK > 0`.
2. **`inventory_movements`**: `unit_cost_bs NUMERIC(14,2) DEFAULT 0 CHECK >= 0`, `total_cost_bs NUMERIC(16,2) DEFAULT 0 CHECK >= 0`, `exchange_rate NUMERIC(12,4) NULL CHECK > 0`, más índice compuesto `IDX_inv_movements_wh_var_created` en `(warehouse_id, variant_id, created_at)`.
3. **`inventory_product_variants`**: `unit_cost_bs NUMERIC(14,2) DEFAULT 0 CHECK >= 0`, `sale_price_bs NUMERIC(14,2) NULL CHECK >= 0`.
4. **`inventory_transfers`** / **`inventory_transfer_items`**: `total_cost_bs NUMERIC(16,2) DEFAULT 0`, `unit_cost_bs NUMERIC(14,2) DEFAULT 0`.
5. **`inventory_adjustment_documents`** / **`inventory_adjustment_items`**: `net_cost_impact_bs NUMERIC(16,2) DEFAULT 0`, `unit_cost_bs NUMERIC(14,2) DEFAULT 0`.
6. **Tabla `inventory_period_snapshots`**:
   - `(period_month VARCHAR(7), warehouse_id UUID, variant_id UUID)` único (`UQ_inv_period_snapshots_month_wh_var`).
   - `cutoff_at TIMESTAMPTZ`, `closing_stock NUMERIC(12,3)`, `closing_value_usd NUMERIC(14,2)`, `closing_value_bs NUMERIC(16,2)`, `closing_unit_cost_bs NUMERIC(14,2)`.
7. **Backfill histórico BCV**:
   - Toma `"rateUsd"` de la tabla `"exchange_rate"` con fecha `<= (created_at AT TIME ZONE 'America/Caracas')::date` ordenada descendente (con fallback a la primera tasa disponible o `0`), poblando todos los lotes, movimientos, variantes, transferencias y ajustes históricos.

---

## 4. Descomposición de Componentes (`AGENTS.md`)

* **`inventory-bolivares.helper.ts`** (+ `.spec.ts`): resolución pura USD ↔ Bs ↔ Caja y cálculo `computeTotalCostBs`.
* **`inventory-bolivares-tx.helper.ts`**: lectura transaccional de la tasa BCV vigente vía `EntityManager`.
* **`inventory-period-snapshot.helper.ts`** (+ `.spec.ts`): límites horarios en `America/Caracas`, enumeración de meses y reductor determinístico de movimientos sobre un estado de apertura.
* **`InventoryPeriodSnapshotService`** (+ `.spec.ts`) y **`InventorySnapshotCron`**: cierre idempotente y *lazy catch-up*.
* **`InventoryValuationBsReportService`** (+ `.spec.ts`), **`inventory-valuation-bs-report.helper.ts`** (+ `.spec.ts`), **`inventory-valuation-bs-excel.helper.ts`** y **`inventory-valuation-bs.hbs`**: cálculo de saldos inicial/entradas/salidas/final y exportación Excel/PDF.
* **Frontend**: `useLatestExchangeRate.ts`, actualización de formularios de ingreso/edición/productos/lotes, `InventoryValuationBsReportModal.tsx`, `InventoryValuationBsReportFilters.tsx` y tarjeta en `ReportsPanel.tsx`.

---

## 5. Manejo de Errores y Seguridad

* Validación de `startDate <= endDate`, `uuid` y valores monetarios no negativos (`@Min(0)` / `CHECK >= 0`).
* Operaciones de cierre de snapshots protegidas con `@Transactional()`, `ON CONFLICT DO UPDATE` / `DO NOTHING` y nunca alterando costos congelados de movimientos ya persistidos.
* Cero `any`, cero spread de DTOs y cero datos sensibles en logs.
