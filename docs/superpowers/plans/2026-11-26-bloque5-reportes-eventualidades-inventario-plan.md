# Plan de Implementación — Bloque 5: Reportes (Estado de Cuenta de Eventualidades, Inventario Consolidado y Fix Detalle de Contratos)

- **Fecha:** 2026-11-26
- **Spec de Referencia:** [`docs/superpowers/specs/2026-11-26-bloque5-reportes-eventualidades-inventario-design.md`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/docs/superpowers/specs/2026-11-26-bloque5-reportes-eventualidades-inventario-design.md)
- **Backlog Diferido (No implementar en este bloque):** [`docs/superpowers/specs/2026-11-26-backlog-comisiones-sip.md`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/docs/superpowers/specs/2026-11-26-backlog-comisiones-sip.md)
- **Repositorios:** `sis-sirca` (Backend) y `sirca-front-app` (Frontend)

---

## Fase 1 — Fix en Detalle de Contratos y Reducción de `ReportsService` (`sis-sirca`)

1. **[TDD Red → Green] Crear `src/reports/reports.service.spec.ts` y extraer `src/reports/helpers/contract-report-excel.helper.ts`:**
   - Escribir test unitario que ejecute `ReportsService.generateExcel(2026, 11)` leyendo el buffer resultante con `ExcelJS.Workbook.xlsx.load(buffer)` para afirmar:
     - Columna 6 (`MONTO PAGADO (Bs)`) en filas de datos y en la fila `TOTAL GENERAL` tiene `numFmt === '"Bs. "#,##0.00'`.
     - La fila `TOTAL GENERAL` tiene `cellCount` / valores definidos cubriendo las 10 columnas (`1..10`) con estilo aplicado en la columna 10 (`NOMBRE DEL ASESOR`).
   - Extraer `renderContractReportExcel(rows, monthLabel, year, logger?)` a `src/reports/helpers/contract-report-excel.helper.ts` (≤ 160 líneas).
   - Aplicar el fix de `"Bs. "#,##0.00` y las 10 columnas en `renderGrandTotal`, manteniendo `src/reports/reports.service.ts` ≤ 170 líneas.
   - **Verificación:** `npx vitest run src/reports/reports.service.spec.ts`

---

## Fase 2 — Helpers Puros con TDD (`sis-sirca`)

1. **Helper puro de Estado de Cuenta de Eventualidades (`src/reports/helpers/eventuality-statement.helper.ts` + `.spec.ts`):**
   - Escribir tests primero (Red → Green) cubriendo:
     - `calculateUsagePercentage(initial, consumed, reserved)` incluyendo borde `initial === 0` y tope `100%`.
     - `calculateEventualityPatientExcess(status, totalCost, totalCoverageDeducted, reservedCoverageAmount)` diferenciando `CLOSED` vs eventualidades activas con reserva y excluyendo `CANCELLED`/`REJECTED`.
     - `buildGeneralStatementRows(periods, eventualities)`: conteo y monto cubierto desglosado por cada uno de los 5 `EventualityType`, más totales consolidados por tipo.
     - `buildDetailedStatementBlocks(periods, eventualities, movements, options)`:
       - Cálculo de `openingBalance` descontando movimientos previos a `startDate` (`America/Caracas`).
       - Cálculo cronológico de `runningRemainingBalance` movimiento a movimiento (`createdAt ASC, id ASC`), piso en `0`, y conciliación final con `reservedCoverage` y `remainingCoverage`.
       - Verificación de que ningún campo de `extractionDetails`, `treatmentItems` ni notas clínicas/CIE-10 aparezca en el modelo de salida.
   - **Verificación:** `npx vitest run src/reports/helpers/eventuality-statement.helper.spec.ts`

2. **Helper puro de Consolidado de Inventario (`src/reports/helpers/inventory-consolidated-report.helper.ts` + `.spec.ts`):**
   - Escribir tests primero (Red → Green) cubriendo:
     - `classifyStockAlert(currentStock, minStock)` → `OUT_OF_STOCK` | `LOW_STOCK` | `OK`.
     - `classifyBatchAlert(batch, todayIso, expirationWindowDays)` → `EXPIRED` | `QUARANTINE` | `EXPIRING_SOON` | `VALID` | `NO_EXPIRY` y cálculo exacto de `daysToExpire`.
     - `buildConsolidatedStockAndAlerts(variants, batches, todayIso, options)` incluyendo valorización total (`currentStock * unitCost`) y ordenamiento de alertas por severidad/urgencia.
     - `buildKardexReportRows(movements)` clasificando los **11 valores** de `InventoryMovementType` mediante un mapa exhaustivo `Record<InventoryMovementType, ...>` (`ENTRY_INITIAL`, `ENTRY_PURCHASE`, `ENTRY_ADJUSTMENT`, `ENTRY_RETURN`, `QUARANTINE_OUT` como `ENTRADA` (+); `EXIT_NURSING_APPLICATION`, `EXIT_DISPENSATION`, `EXIT_EVENTUALITY`, `EXIT_ADJUSTMENT`, `EXIT_EXPIRED`, `QUARANTINE_IN` como `SALIDA` (-)), con etiquetas en español y sumatorias de entradas, salidas, devoluciones, cuarentena y ajustes.
   - **Verificación:** `npx vitest run src/reports/helpers/inventory-consolidated-report.helper.spec.ts`

---

## Fase 3 — DTOs, Builders ExcelJS y Sub-servicios (`sis-sirca`)

1. **DTOs de Consulta (`src/reports/dto/`):**
   - `eventuality-statement-query.dto.ts`: `EventualityStatementQueryDto` (`class`, propiedades `readonly`, `@Transform` trim en strings, `@IsUUID('4')`, `@IsEnum(EventualityType)`, `@IsDateString()`, `@ApiPropertyOptional`).
   - `inventory-consolidated-query.dto.ts`: `InventoryConsolidatedQueryDto` (`class`, `readonly`, `startDate`, `endDate`, `productType`, `categoryId`, `alertFilter`, `expirationWindowDays`).
2. **Builders ExcelJS (`src/reports/helpers/`):**
   - `eventuality-statement-excel.helper.ts`: `buildGeneralStatementExcel(data, logger)` (2 hojas: `Estado de Cuenta General` y `Resumen por Tipo`) y `buildDetailedStatementExcel(data, logger)` (1 hoja jerárquica por período → cabecera eventualidad → `EventualityMovement` con `Saldo Restante ($)`).
   - `inventory-report-excel.helper.ts`: `buildInventoryConsolidatedExcel(data, logger)` (3 hojas: `Stock Actual`, `Alertas` y `Kardex de Movimientos`).
   - Reutilizar utilidades de `src/reports/report-utils.ts` (`BRAND_COLORS`, `createWorkbook`, `finishWorkbook`, `applyTitleRowStyle`, `applyTableHeaderStyle`, `applyDataCellStyle`, `applyGrandTotalStyle`, `getGeneratedAtTimestamp`, `loadLogoBase64`).
3. **Sub-servicios + Tests Unitarios (`src/reports/services/`):**
   - `eventuality-account-statement.service.ts` + `.spec.ts` (≤ 240L, ≤ 4 deps):
     - Validación de rango de fechas (`America/Caracas`) y regla de alcance obligatorio cuando no se pasa `contractId`/`contractPersonId`/`personId`.
     - Consultas TypeORM usando sintaxis de `QueryBuilder` / `relations: { ... }` sobre `ContractCoveragePeriod`, `Eventuality` (con `doctor`, `contractPerson`, `person`, `plan`, `contract`, `portfolio`) y `EventualityMovement`.
     - Métodos públicos: `buildGeneralData(query)`, `buildDetailedData(query)`, `generateGeneralExcel(query)`, `generateGeneralPdf(query)`, `generateDetailedExcel(query)`, `generateDetailedPdf(query)`.
   - `inventory-consolidated-report.service.ts` + `.spec.ts` (≤ 230L, ≤ 4 deps):
     - Validación de rango `startDate <= endDate` en `America/Caracas`.
     - Consultas TypeORM sobre `InventoryProductVariant`, `InventoryBatch` e `InventoryMovement` (filtrando `deletedAt IS NULL`).
     - Métodos públicos: `buildReportData(query)`, `generateExcel(query)`, `generatePdf(query)`.
   - **Verificación:** `npx vitest run src/reports/services/`

---

## Fase 4 — Plantillas PDF, Controladores Segregados y Módulo (`sis-sirca`)

1. **Plantillas Handlebars (`src/pdf/templates/`):**
   - `eventuality-statement-general.hbs` (landscape, membrete SIRCA, KPI cards, tabla períodos + tabla resumen por tipo).
   - `eventuality-statement-detailed.hbs` (landscape, membrete SIRCA, bloques por período, cabeceras de eventualidad + sub-tabla de movimientos con columna de saldo corrido y pie de conciliación).
   - `inventory-consolidated.hbs` (landscape, membrete SIRCA, KPI cards, alertas prioritarias, tabla de stock consolidado y tabla Kardex).
2. **Controladores Segregados (`src/reports/controllers/`):**
   - `eventuality-reports.controller.ts` + `.spec.ts` (`@Controller('reports')`, `@RequirePermissions('read:reports', 'read:eventualities')`, 4 rutas `GET eventuality-statement/{general,detailed}/{excel,pdf}`).
   - `inventory-reports.controller.ts` + `.spec.ts` (`@Controller('reports')`, `@RequirePermissions('read:reports', 'read:inventory')`, 2 rutas `GET inventory/consolidated/{excel,pdf}`).
3. **Módulo (`src/reports/reports.module.ts`):**
   - Registrar en `TypeOrmModule.forFeature([...])`: `ContractCoveragePeriod`, `Eventuality`, `EventualityMovement`, `InventoryProductVariant`, `InventoryBatch`, `InventoryMovement`.
   - Registrar `EventualityReportsController`, `InventoryReportsController`, `EventualityAccountStatementService`, `InventoryConsolidatedReportService` en `controllers` / `providers` / `exports`.
   - **Verificación:** `npx vitest run src/reports/`

---

## Fase 5 — Integración Frontend (`sirca-front-app`)

1. **Tipos y Utilidad de Descarga Binaria (`lib/types.ts` / `lib/report-download.ts`):**
   - Definir interfaces/enums de filtros (`EventualityStatementMode`, `InventoryReportAlertFilter`) y helper reutilizable `downloadReportFile(url, fallbackFilename)` para evitar duplicar la lógica `fetch -> blob -> <a download>` entre `ReportsPanel`, `ContractEventualityStatementModal` e `InventoryConsolidatedReportModal`.
2. **Centro de Reportes (`components/dashboard/reports/`):**
   - Crear `EventualityStatementReportFilters.tsx` (filtros: modalidad General/Detallado, selector de contrato, selector dinámico de afiliado del contrato, cartera, tipo de eventualidad, rango `startDate`/`endDate`).
   - Crear `InventoryConsolidatedReportFilters.tsx` (filtros: `startDate`, `endDate`, tipo de producto, categoría, filtro de alertas).
   - Integrar las 2 nuevas tarjetas en `ReportsPanel.tsx` manteniendo compatibilidad total con los 5 reportes existentes.
3. **Acceso Directo en Detalle de Contrato (`components/dashboard/contracts/`):**
   - Crear `ContractEventualityStatementModal.tsx` (acepta `contractId`, opcional `contractPersonId` y `affiliateLabel`, selector General/Detallado, fechas opcionales y botones Excel/PDF).
   - En `ContractDetails.tsx`: agregar botón **"Estado de Cuenta"** en la barra superior de acciones (bajo `<Can any={['read:reports', 'read:eventualities']}>`) y botón por cada fila de afiliado en *"Afiliados del Contrato"* para abrir el modal pre-filtrado para ese afiliado.
4. **Acceso Directo en Inventario (`components/dashboard/inventory/`):**
   - Crear `InventoryConsolidatedReportModal.tsx` (rango de fechas del Kardex, filtros opcionales y botones Excel/PDF).
   - En `InventoryManager.tsx`: agregar botón **"Reporte Consolidado"** (bajo `<Can any={['read:reports', 'read:inventory']}>`).

---

## Fase 6 — Auditoría de Calidad y Verificación Integral

1. **Backend (`c:\Users\User\Proyectos\sirca\sis-sirca`):**
   ```powershell
   npm run audit:lines
   npm run check-types
   npm run test
   npm run build
   ```
   - Confirmar **0** archivos nuevos o editados por encima de los límites (`≤ 300L` servicios, `≤ 250L` controladores, `≤ 5` dependencias).
   - Confirmar **0** ocurrencias de `any`, `...dto` spread, `console.log` o fugas de PHI en logs.
2. **Frontend (`c:\Users\User\Proyectos\sirca\sirca-front-app`):**
   ```powershell
   pnpm exec tsc --noEmit
   pnpm run lint
   pnpm run build
   ```
3. **Verificación funcional de templates y buffers:**
   - Probar en los `.spec.ts` que los buffers `.xlsx` generados se parsean correctamente con `ExcelJS` y que `PdfService.generatePdf` recibe el nombre exacto de plantilla (`eventuality-statement-general`, `eventuality-statement-detailed`, `inventory-consolidated`) y `landscape: true`.
