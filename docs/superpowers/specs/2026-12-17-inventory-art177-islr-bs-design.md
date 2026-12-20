# Diseño: Reporte Art. 177 ISLR (SENIAT) — Inventario Valorizado en Bolívares por Almacén y Capa de Costo

**Fecha:** 2026-12-17  
**Estado:** Aprobado  
**Ámbito:** Backend (`sis-sirca`) y Frontend (`sirca-front-app`)

---

## 1. Objetivos y Alcance

Adaptar el reporte de Inventario Valorizado en Bolívares (`/reports/inventory/valuation-bs/excel` y `/pdf`) y el subsistema de cierres mensuales (`inventory_period_snapshots`) al formato oficial venezolano exigido por el **Artículo 177 del Reglamento de la Ley de Impuesto Sobre la Renta (ISLR)** para fiscalización SENIAT:

1. **Granularidad por Capa de Costo (Lote + Costo Unitario Bs.)**: Cada producto con lotes adquiridos a distinto costo en Bs. genera filas separadas sin promediar ni diluir costos históricos; los lotes con existencia final `0` dejan de arrastrarse al período siguiente.
2. **Soporte por Almacén y Consolidado Global**:
   - **Por almacén (`warehouseId`)**: Incluye `TRANSFER_IN` en `ENTRADAS` y `TRANSFER_OUT` en `SALIDAS` de ese almacén.
   - **Vista Global (sin `warehouseId`)**: Excluye las transferencias internas (`neto 0`) y consolida existencias entre almacenes compartiendo exactamente la misma clave `(variantId, batchNumber, layerUnitCostBs)`.
3. **Clasificación de Salidas y Autoconsumo**: Todas las salidas operativas (`EXIT_DISPENSATION`, `EXIT_EVENTUALITY`, `EXIT_NURSING_APPLICATION`, `EXIT_ADJUSTMENT`, `EXIT_EXPIRED`, `QUARANTINE_IN` y `TRANSFER_OUT` en modo almacén) se registran en `SALIDAS`; `AUTOCONSUMO` (`Cant`, `Monto Bs.`) se mantiene en `0` con sus fórmulas vivas habilitadas conforme al Art. 177.
4. **Identificación y Encabezado Fiscal**:
   - `CODIGO`: utiliza `variant.alternativeCode` cuando existe, con respaldo automático a `variant.sku`.
   - Encabezado fiscal configurable por variables de entorno (`COMPANY_FISCAL_NAME`, `COMPANY_FISCAL_RIF`, `COMPANY_FISCAL_ADDRESS`) con valores por defecto de **SALUD INTEGRAL EL ROSARIO, C.A.** (`RIF: J - 50177638-5`, `Carretera K Edificio Hospital el Rosario Piso 1 Local S/N`).
5. **Fórmulas Vivas en Excel y PDF Horizontal**: Excel (`.xlsx`) de 15 columnas (`A..O`) con fórmulas nativas por fila y fila `TOTALES` `=SUM(...)`, más pestaña auditable `Detalle Movimientos (Bs)`, y PDF horizontal homologado.

---

## 2. Arquitectura y Flujo de Datos

```mermaid
flowchart LR
    M["inventory_movements<br/>(batch_id, batchNumber, unit_cost_bs)"] --> S["InventoryPeriodSnapshotService<br/>(Capa: month + warehouse + variant + batch + costBs)"]
    S --> R["InventoryValuationBsReportService"]
    M --> R
    V["inventory_product_variants<br/>(alternative_code / sku)"] --> R
    R --> H["inventory-valuation-bs-report.helper.ts<br/>(Agrupación por Capa de Costo)"]
    H --> X["inventory-valuation-bs-excel.helper.ts<br/>(Art. 177 A..O + Fórmulas Vivas)"]
    H --> P["inventory-valuation-bs.hbs<br/>(PDF Horizontal Art. 177)"]
```

---

## 3. Modelo de Datos (`inventory_period_snapshots`)

La tabla `inventory_period_snapshots` evoluciona mediante migración `1795200000000-UpgradePeriodSnapshotsToCostLayers.ts`:

- Columnas añadidas:
  - `batch_id` (`uuid NULL`, FK `FK_inv_snap_batch` hacia `inventory_batches(id)` `ON DELETE SET NULL`, índice `IDX_inv_period_snapshots_batch`).
  - `batch_number` (`varchar(80) NOT NULL DEFAULT 'SIN-LOTE'`).
  - `layer_unit_cost_bs` (`numeric(14,2) NOT NULL DEFAULT 0`, check `CHK_inv_snap_layer_unit_cost_bs >= 0`).
- Nuevo índice único:
  - `UQ_inv_period_snapshots_month_wh_var_layer` sobre `(period_month, warehouse_id, variant_id, batch_number, layer_unit_cost_bs)`.
- La migración limpia `inventory_period_snapshots` (`TRUNCATE`) para que los snapshots de meses cerrados se recalculen determinísticamente por capa de costo en el siguiente acceso o ejecución del cron.

---

## 4. Estructura Exacta del Reporte Art. 177 (`A..O`)

- **Filas 1–4**: Empresa, RIF, Almacén, Mes/Período (`Mes: <MES YYYY>` si el rango es un mes calendario completo, o `Período: DD/MM/YYYY al DD/MM/YYYY`), Dirección y título legal Art. 177.
- **Fila 6 (Grupos)**: `ARTÍCULO` (`A6:B6`), `Existencia Inicial` (`C6:E6`), `ENTRADAS` (`F6:H6`), `SALIDAS` (`I6:K6`), `AUTOCONSUMO` (`L6:M6`), `Existencia Final` (`N6:O6`).
- **Fila 7 (Columnas)**: `CODIGO`, `DESCRIPCIÓN`, `Cant.`, `Costo U`, `Monto Bs.`, `Cant.`, `Costo U`, `Monto Bs.`, `Cant.`, `Costo U`, `Monto Bs.`, `Cant`, `Monto Bs.`, `Cant.`, `Monto Bs.`.
- **Fórmulas por fila (`r`)**:
  - `E{r} = C{r}*D{r}`
  - `H{r} = F{r}*G{r}`
  - `J{r} = D{r}` (si tiene existencia inicial) o `G{r}` (si ingresó en el período) cuando `salidas > 0`; `0` sin salidas
  - `K{r} = I{r}*J{r}`
  - `M{r} = L{r}*D{r}` (o `*G{r}` si es ingreso nuevo, o `*J{r}`)
  - `N{r} = C{r}+F{r}-I{r}-L{r}`
  - `O{r} = N{r}*D{r}` (o `*G{r}`)
- **Orden y resaltado**: primero filas arrastradas (`Existencia Inicial > 0`), luego ingresos nuevos del período (`Existencia Inicial = 0` y `ENTRADAS > 0`) con fondo amarillo suave `#FFF9DB`.
- **Fila `TOTALES`**: fórmulas `=SUM(col8:colN)` en columnas de cantidades y montos en Bs. (`C, E, F, H, I, K, L, M, N, O`).

---

## 5. Estrategia de Pruebas y Criterios de Aceptación

- Tests unitarios puros para capas de costo por lote, clasificación de transferencias por almacén vs. global y continuidad exacta entre meses.
- Tests de integración del libro ExcelJS cargando el `.xlsx` generado para verificar encabezados, fórmulas por celda y totales `SUM(...)`.
- Verificación completa: `pnpm run audit:lines`, `pnpm run check-types`, `pnpm run check-lint`, `pnpm test`, `pnpm run build`, `pnpm run migrations:run` en backend y `tsc`, `eslint`, `next build` en frontend.
