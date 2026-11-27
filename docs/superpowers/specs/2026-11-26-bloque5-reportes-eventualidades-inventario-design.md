# Especificación de Diseño — Bloque 5: Reportes (Estado de Cuenta de Eventualidades, Inventario Consolidado y Fix Detalle de Contratos)

- **Fecha:** 2026-11-26
- **Estado:** Propuesto para implementación (Spec-Driven)
- **Módulos afectados:**
  - Backend (`sis-sirca`): `src/reports/`, `src/pdf/templates/`
  - Frontend (`sirca-front-app`): `components/dashboard/reports/`, `components/dashboard/contracts/`, `components/dashboard/inventory/`
- **Referencias:**
  - [AGENTS.md](file:///c:/Users/User/Proyectos/sirca/sis-sirca/AGENTS.md)
  - [GLOSSARY.md](file:///c:/Users/User/Proyectos/sirca/sis-sirca/GLOSSARY.md)
  - [Backlog Diferido — Comisiones SIP](file:///c:/Users/User/Proyectos/sirca/sis-sirca/docs/superpowers/specs/2026-11-26-backlog-comisiones-sip.md)

---

## 1. Visión General y Objetivos

El Bloque 5 amplía la suite de reportería financiera y operativa de **SIS-SIRCA** con dos reportes de alto impacto en formato dual (**Excel `.xlsx` + PDF**) y resuelve un defecto detectado en el reporte existente de **Detalle de Contratos**:

1. **Estado de Cuenta de Eventualidades (General y Detallado — Excel + PDF):**
   - **Modalidad General:** consolida el estado financiero de cada período de cobertura (`ContractCoveragePeriod`) por contrato/afiliado: cobertura inicial, reservada, consumida, disponible, porcentaje de uso, conteo y montos cubiertos por tipo de eventualidad (`APS`, `CONSULTATION`, `STUDY`, `EMERGENCY`, `HOSPITALIZATION`) y excedente a cargo del paciente.
   - **Modalidad Detallada:** presenta, por cada período de cobertura, la cabecera de cada eventualidad (número de siniestro, fecha, tipo, clínica o médico, estado, costo total, monto cubierto, monto reservado y excedente paciente) seguida de sus movimientos contables de cobertura (`EventualityMovement`) con **saldo de cobertura restante corrido** tras cada movimiento. Por decisión explícita de negocio, **no** incluye el desglose ítem por ítem de consumo (`EventualityExtractionDetail` ni `EventualityTreatmentItem`).
   - Accesible tanto desde el Centro de Reportes (`ReportsPanel.tsx`) con filtros avanzados como de forma directa desde `ContractDetails.tsx` (a nivel de contrato completo o de un afiliado específico).
2. **Reporte Consolidado de Inventario (Excel + PDF):**
   - Consolida en un mismo entregable: (a) stock actual por producto, variante y lote con valorización, (b) alertas de stock agotado/bajo mínimo y lotes vencidos/en cuarentena/próximos a vencer, y (c) Kardex histórico de entradas, salidas y ajustes filtrado por rango de fechas.
   - Accesible desde `ReportsPanel.tsx` y directamente desde `/dashboard/inventario` (`InventoryManager.tsx`).
3. **Corrección y Refactorización Ligera en Detalle de Contratos (`reports.service.ts`):**
   - Corregir el formato numérico de la columna `MONTO PAGADO (Bs)` (`$#,##0.00` → `"Bs. "#,##0.00`) en filas de datos y total general.
   - Alinear exactamente las 10 columnas de `renderGrandTotal` (`totalCols = 10`).
   - Extraer la renderización ExcelJS a un helper puro/estático para reducir `reports.service.ts` por debajo del límite duro de 300 líneas establecido en `AGENTS.md`.

> [!NOTE]
> **Alcance diferido explícitamente:** Las correcciones y cambios funcionales del reporte de **Comisiones SIP** (`src/reports/sip-commissions.service.ts`) quedan fuera de este bloque por decisión del usuario y están documentadas íntegramente en [`2026-11-26-backlog-comisiones-sip.md`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/docs/superpowers/specs/2026-11-26-backlog-comisiones-sip.md).

---

## 2. Arquitectura y Cumplimiento de Métricas (`AGENTS.md`)

Actualmente `src/reports/reports.controller.ts` tiene **222 líneas** y **5 dependencias** en su constructor (el límite duro de `AGENTS.md` es 250 líneas y 5 dependencias). Agregar nuevos endpoints y servicios en ese mismo controlador violaría las reglas de arquitectura. Por ello, se aplica segregación de controladores manteniendo el prefijo `@Controller('reports')` (preservando el rewrite `/reports/:path*` configurado en `sirca-front-app/next.config.ts`).

```mermaid
flowchart TB
    subgraph FE["Frontend (sirca-front-app)"]
        RP["ReportsPanel.tsx<br/>(/dashboard/reportes)"]
        CD["ContractDetails.tsx +<br/>ContractEventualityStatementModal"]
        IM["InventoryManager.tsx +<br/>InventoryConsolidatedReportModal"]
    end

    subgraph CTRL["Controladores Segregados (@Controller('reports'))"]
        RC["ReportsController<br/>(existente · 5 reportes)"]
        ERC["EventualityReportsController<br/>(nuevo · 4 endpoints)"]
        IRC["InventoryReportsController<br/>(nuevo · 2 endpoints)"]
    end

    subgraph SVC["Sub-servicios de Reporte (<= 250L, <= 4 deps)"]
        RS["ReportsService<br/>(Detalle de Contratos + fix)"]
        EASS["EventualityAccountStatementService"]
        ICRS["InventoryConsolidatedReportService"]
    end

    subgraph HELPERS["Helpers Puros + Builders ExcelJS + PDF"]
        CRXH["contract-report-excel.helper.ts"]
        ESH["eventuality-statement.helper.ts<br/>(TDD puro)"]
        ESXH["eventuality-statement-excel.helper.ts"]
        ICRH["inventory-consolidated-report.helper.ts<br/>(TDD puro)"]
        ICRXH["inventory-report-excel.helper.ts"]
        PDF["PdfService (Handlebars .hbs)"]
    end

    RP --> RC
    RP --> ERC
    RP --> IRC
    CD --> ERC
    IM --> IRC

    RC --> RS
    ERC --> EASS
    IRC --> ICRS

    RS --> CRXH
    RS --> PDF
    EASS --> ESH
    EASS --> ESXH
    EASS --> PDF
    ICRS --> ICRH
    ICRS --> ICRXH
    ICRS --> PDF
```

### Presupuesto de Archivos y Métricas

| Archivo | Rol | Límite Objetivo | Deps Constructor |
| :--- | :--- | :--- | :--- |
| `src/reports/controllers/eventuality-reports.controller.ts` | Endpoints Excel/PDF Estado de Cuenta | ≤ 140 líneas | 1 (`EventualityAccountStatementService`) |
| `src/reports/controllers/inventory-reports.controller.ts` | Endpoints Excel/PDF Inventario Consolidado | ≤ 100 líneas | 1 (`InventoryConsolidatedReportService`) |
| `src/reports/services/eventuality-account-statement.service.ts` | Consultas TypeORM + orquestación General/Detallado | ≤ 240 líneas | 4 (`ContractCoveragePeriod` repo, `Eventuality` repo, `EventualityMovement` repo, `PdfService`) |
| `src/reports/services/inventory-consolidated-report.service.ts` | Consultas TypeORM inventario + Kardex + orquestación | ≤ 230 líneas | 4 (`InventoryProductVariant` repo, `InventoryBatch` repo, `InventoryMovement` repo, `PdfService`) |
| `src/reports/reports.service.ts` | Fix Detalle Contratos + delegación ExcelJS | ≤ 170 líneas | 2 (`Invoice` repo, `PdfService`) |
| `src/reports/helpers/eventuality-statement.helper.ts` | Cálculo puro períodos, desglose por tipo y saldo corrido | ≤ 220 líneas | 0 (puro) |
| `src/reports/helpers/eventuality-statement-excel.helper.ts` | Builders ExcelJS General y Detallado | ≤ 260 líneas | 0 (stateless) |
| `src/reports/helpers/inventory-consolidated-report.helper.ts` | Alertas stock/vencimiento + consolidación Kardex | ≤ 220 líneas | 0 (puro) |
| `src/reports/helpers/inventory-report-excel.helper.ts` | Builder ExcelJS 3 hojas (Stock, Alertas, Kardex) | ≤ 260 líneas | 0 (stateless) |
| `src/reports/helpers/contract-report-excel.helper.ts` | Builder ExcelJS Detalle Contratos (con fix Bs. y 10 cols) | ≤ 160 líneas | 0 (stateless) |
| `src/reports/dto/eventuality-statement-query.dto.ts` | DTO filtros Estado de Cuenta | ≤ 80 líneas | N/A |
| `src/reports/dto/inventory-consolidated-query.dto.ts` | DTO filtros Inventario Consolidado | ≤ 70 líneas | N/A |

---

## 3. Diseño Detallado: Estado de Cuenta de Eventualidades

### 3.1 Endpoints y Seguridad (`EventualityReportsController`)

- **Prefijo:** `@Controller('reports')`
- **Permisos:** `@RequirePermissions('read:reports', 'read:eventualities')` (evaluación OR en `PermissionsGuard`; permite descarga desde Centro de Reportes con `read:reports` y desde fichas operativas/contratos para usuarios con `read:eventualities` o `read:reports`).
- **Rutas:**
  1. `GET /reports/eventuality-statement/general/excel` → `Content-Disposition: attachment; filename="estado-cuenta-eventualidades-general-<scope>.xlsx"`
  2. `GET /reports/eventuality-statement/general/pdf` → `Content-Disposition: attachment; filename="estado-cuenta-eventualidades-general-<scope>.pdf"`
  3. `GET /reports/eventuality-statement/detailed/excel` → `Content-Disposition: attachment; filename="estado-cuenta-eventualidades-detallado-<scope>.xlsx"`
  4. `GET /reports/eventuality-statement/detailed/pdf` → `Content-Disposition: attachment; filename="estado-cuenta-eventualidades-detallado-<scope>.pdf"`

### 3.2 Contrato de Entrada (`EventualityStatementQueryDto`)

Clase con propiedades `readonly`, decoradores `class-validator` + `class-transformer` + `@ApiPropertyOptional`:

| Campo | Tipo | Validación | Descripción |
| :--- | :--- | :--- | :--- |
| `contractId` | `string?` | `@IsOptional() @IsUUID('4')` | Filtra por contrato específico |
| `contractPersonId` | `string?` | `@IsOptional() @IsUUID('4')` | Filtra por afiliación específica dentro del contrato |
| `personId` | `string?` | `@IsOptional() @IsUUID('4')` | Filtra por persona (puede abarcar sus afiliaciones en uno o más contratos) |
| `portfolioId` | `string?` | `@IsOptional() @IsUUID('4')` | Filtra por cartera (`Contract.portfolio`) |
| `eventualityType` | `EventualityType?` | `@IsOptional() @IsEnum(EventualityType)` | Filtra eventualidades por tipo (`APS`, `CONSULTATION`, `STUDY`, `EMERGENCY`, `HOSPITALIZATION`) |
| `startDate` | `string?` | `@IsOptional() @IsDateString()` | Fecha inicial (`YYYY-MM-DD`, zona `America/Caracas`) |
| `endDate` | `string?` | `@IsOptional() @IsDateString()` | Fecha final (`YYYY-MM-DD`, zona `America/Caracas`) |

**Reglas de validación de alcance en el servicio:**
1. Si `startDate` o `endDate` se envían de forma incompleta (uno sin el otro) → `BadRequestException('Debe indicar tanto startDate como endDate.')`.
2. Si `startDate > endDate` → `BadRequestException('La fecha inicial no puede ser posterior a la fecha final.')`.
3. **Protección contra consultas sin acotar:** si no se especifica ningún identificador de sujeto (`contractId`, `contractPersonId`, `personId`), entonces `startDate` y `endDate` son **obligatorios** (si faltan, `BadRequestException`). Cuando sí hay `contractId`, `contractPersonId` o `personId`, las fechas son opcionales (por defecto muestra todo el historial de los períodos encontrados dentro del alcance).

### 3.3 Reglas de Negocio y Cálculos (`eventuality-statement.helper.ts`)

1. **Invariante de Cobertura (`ContractCoveragePeriod`):**
   - Cada período expone `initialCoverage`, `reservedCoverage`, `consumedCoverage` y `remainingCoverage` en USD (`NUMERIC(10, 2)`).
   - **Porcentaje de uso (`usagePercentage`):**
     $$\text{usagePercentage} = \begin{cases} 0 & \text{si } \text{initialCoverage} \le 0 \\ \min\left(100,\; \text{roundMoney}\left(\frac{\text{consumedCoverage} + \text{reservedCoverage}}{\text{initialCoverage}} \times 100\right)\right) & \text{si } \text{initialCoverage} > 0 \end{cases}$$
2. **Tratamiento de Estados de Eventualidad (`EventualityStatus`):**
   - Las eventualidades con estado `CANCELLED` o `REJECTED` **no** suman al conteo de eventualidades activas/procesadas, ni al `totalCost`, ni al `totalCoverageDeducted`, ni al `patientExcessAmount` del período (en Modalidad Detallada pueden omitirse o mostrarse solo si no tienen impacto; para evitar confusión contable, los movimientos/totales activos excluyen `CANCELLED` y `REJECTED`).
3. **Excedente a Cargo del Paciente (`patientExcessAmount`):**
   - Por eventualidad: `Math.max(0, roundMoney(Number(eventuality.totalCost) - Number(eventuality.totalCoverageDeducted) - Number(eventuality.reservedCoverageAmount)))` cuando esté en curso con reserva, o más precisamente para evitar doble conteo:
     - Si la eventualidad está `CLOSED`: `excess = Math.max(0, roundMoney(totalCost - totalCoverageDeducted))`.
     - Si está abierta/en curso (`PENDING_APPROVAL`, `CLINIC_PROCESS`, `DOCTOR_QUEUE`, `SCHEDULED`, `WAITING_INVOICE`, `UNDER_ADMIN_REVIEW`): `effectiveCovered = totalCoverageDeducted + reservedCoverageAmount`, `excess = Math.max(0, roundMoney(totalCost - effectiveCovered))`.
   - De este modo, mientras una hospitalización tiene cobertura reservada aún no consolidada, no se reporta falsamente la reserva como excedente del paciente.
4. **Cálculo del Saldo Restante Corrido (`runningRemainingBalance`) en Modalidad Detallada:**
   - Para cada `ContractCoveragePeriod` se obtienen todos sus `EventualityMovement` (vinculados a eventualidades no `CANCELLED`/`REJECTED`) ordenados cronológicamente por `createdAt ASC, id ASC`.
   - Si existe filtro `startDate`, los movimientos anteriores a `startDate 00:00:00` (`America/Caracas`) conforman `priorDeductedSum`, estableciendo el saldo de apertura de la ventana:
     $$\text{openingBalance} = \max\left(0,\; \text{roundMoney}(\text{initialCoverage} - \text{priorDeductedSum})\right)$$
     Si no existe `startDate`, `openingBalance = initialCoverage`.
   - Por cada movimiento $m_i$ dentro del rango (y filtrado por `eventualityType` si aplica — nota: el saldo corrido refleja todos los movimientos del período hasta ese instante para que el saldo sea real respecto a la póliza, y cuando hay filtro `eventualityType` se recalcula el saldo cronológico sobre la línea temporal completa del período antes de filtrar las eventualidades visibles):
     $$\text{runningRemainingBalance}_i = \max\left(0,\; \text{roundMoney}(\text{balance}_{i-1} - m_i.\text{coverageDeductedAmount})\right)$$
   - Al pie de cada bloque de período se muestra la conciliación explícita:
     - **Cobertura Inicial:** `initialCoverage`
     - **Total Deducido en Movimientos:** `sum(coverageDeductedAmount)`
     - **Reserva Activa Actual:** `reservedCoverage`
     - **Disponible Actual en Período:** `remainingCoverage`

### 3.4 Estructura de Salidas — Modalidad General

- **Excel (`estado-cuenta-eventualidades-general-<scope>.xlsx`):**
  - **Hoja 1: `Estado de Cuenta General`:**
    - Cabecera corporativa SIRCA (logo, título, filtros aplicados, fecha/hora generación Caracas).
    - Tarjetas resumen en filas superiores (Total Períodos, Cobertura Inicial Total, Reservado Total, Consumido Total, Disponible Total, Excedente Paciente Total).
    - Tabla principal (1 fila por `ContractCoveragePeriod`):
      1. `CONTRATO`
      2. `CARTERA`
      3. `CÉDULA AFILIADO`
      4. `NOMBRE AFILIADO`
      5. `ROL` (`Titular` / `Afiliado`)
      6. `PLAN`
      7. `PERÍODO` (`#N · dd/MM/yyyy - dd/MM/yyyy`)
      8. `ESTADO PERÍODO` (`Activo` / `Cerrado`)
      9. `COBERTURA INICIAL ($)`
      10. `RESERVADO ($)`
      11. `CONSUMIDO ($)`
      12. `DISPONIBLE ($)`
      13. `% USO`
      14. `CANT. EVENTUALIDADES`
      15. `APS ($)` | `CONSULTA ($)` | `ESTUDIO ($)` | `EMERGENCIA ($)` | `HOSPITALIZACIÓN ($)` (con conteo en columna adyacente o formato `N · $X.XX` en PDF y columnas separadas `APS (#)` / `APS ($)` o totales numéricos puros en Excel para permitir autosumas) → **Decisión:** en Excel columnas numéricas puras por tipo (`APS (#)`, `APS ($)`, `CONSULTA (#)`, `CONSULTA ($)`, `ESTUDIO (#)`, `ESTUDIO ($)`, `EMERGENCIA (#)`, `EMERGENCIA ($)`, `HOSP. (#)`, `HOSP. ($)`, `EXCEDENTE PACIENTE ($)`), con fila final `TOTAL GENERAL`.
  - **Hoja 2: `Resumen por Tipo`:** tabla agregada con los 5 `EventualityType`, cantidad total, costo total, cobertura SIRCA total, excedente paciente total y `%` sobre el total consumido.
- **PDF (`src/pdf/templates/eventuality-statement-general.hbs`, `landscape: true`):**
  - Membrete SIRCA, chips de filtros aplicados, 5 KPI cards financieras, tabla resumen por período (con columnas compactas: Contrato/Cartera, Afiliado/Plan, Período, Inicial, Reservado, Consumido, Disponible, % Uso, Siniestros por Tipo como badges `APS: 2 ($40.00)`, Excedente Paciente) y tabla resumen consolidada por tipo de eventualidad.

### 3.5 Estructura de Salidas — Modalidad Detallada

- **Restricción de Contenido (Cero Ítems de Consumo y Cero PHI Clínica):**
  - Muestra exclusivamente cabeceras de `Eventuality` + sus filas de `EventualityMovement`.
  - **Prohibido** incluir `EventualityExtractionDetail`, `EventualityTreatmentItem` ni diagnósticos CIE-10 o notas clínicas (`medicalReportNotes`).
- **Excel (`estado-cuenta-eventualidades-detallado-<scope>.xlsx`):**
  - **Hoja 1: `Estado de Cuenta Detallado`:**
    - Por cada `ContractCoveragePeriod`:
      - Barra de bloque de afiliado/período (verde institucional): `CONTRATO | AFILIADO (CÉDULA) | PLAN | PERÍODO #N | INICIAL: $X | RESERVADO: $X | CONSUMIDO: $X | DISPONIBLE: $X`.
      - Tabla unificada dentro del bloque con columnas:
        1. `NIVEL / SINIESTRO` (`Eventuality.claimNumber` en cabecera; `↳ Movimiento` en movimientos)
        2. `FECHA` (`dd/MM/yyyy` para eventualidad; `dd/MM/yyyy HH:mm` para movimiento)
        3. `TIPO / CATEGORÍA` (Tipo de eventualidad en cabecera; `MovementCategory` en movimiento)
        4. `CLÍNICA / MÉDICO / DESCRIPCIÓN` (`clinicName` o `doctor.name` en cabecera; `movement.description` en movimiento)
        5. `ESTADO / LÍMITE` (Estado ES en cabecera; `Consume límite: Sí/No` en movimiento)
        6. `COSTO TOTAL ($)` (`eventuality.totalCost` / `movement.costAmount`)
        7. `COBERTURA / DEDUCCIÓN ($)` (`eventuality.totalCoverageDeducted` / `movement.coverageDeductedAmount`)
        8. `RESERVADO ($)` (`eventuality.reservedCoverageAmount` en cabecera; `-` en movimiento)
        9. `EXCEDENTE PACIENTE ($)` (`patientExcessAmount` en cabecera; `-` en movimiento)
        10. `SALDO RESTANTE COBERTURA ($)` (`runningRemainingBalance` tras cada movimiento; saldo al cierre del evento en cabecera si no tiene movimientos)
      - Fila de conciliación del período y Gran Total al final.
- **PDF (`src/pdf/templates/eventuality-statement-detailed.hbs`, `landscape: true`):**
  - Membrete SIRCA, filtros aplicados, bloques por período de cobertura con barra KPI del afiliado, tarjeta/fila cabecera por eventualidad y sub-tabla compacta de `EventualityMovement` con saldo corrido resaltado en la última columna, más bloque de conciliación final.

---

## 4. Diseño Detallado: Reporte Consolidado de Inventario

### 4.1 Endpoints y Seguridad (`InventoryReportsController`)

- **Prefijo:** `@Controller('reports')`
- **Permisos:** `@RequirePermissions('read:reports', 'read:inventory')`
- **Rutas:**
  1. `GET /reports/inventory/consolidated/excel` → `attachment; filename="inventario-consolidado-<startDate>-a-<endDate>.xlsx"`
  2. `GET /reports/inventory/consolidated/pdf` → `attachment; filename="inventario-consolidado-<startDate>-a-<endDate>.pdf"`

### 4.2 Contrato de Entrada (`InventoryConsolidatedQueryDto`)

| Campo | Tipo | Validación | Descripción |
| :--- | :--- | :--- | :--- |
| `startDate` | `string` | `@IsNotEmpty() @IsDateString()` | Fecha inicio del Kardex (`YYYY-MM-DD`, Caracas) |
| `endDate` | `string` | `@IsNotEmpty() @IsDateString()` | Fecha fin del Kardex (`YYYY-MM-DD`, Caracas) |
| `productType` | `InventoryProductType?` | `@IsOptional() @IsEnum(InventoryProductType)` | `MEDICAMENTO` o `MATERIAL_MEDICO` |
| `categoryId` | `string?` | `@IsOptional() @IsUUID('4')` | Filtro por `InventoryCategory` |
| `alertFilter` | `InventoryAlertFilter?` | `@IsOptional() @IsIn(['ALL', 'ALERTS_ONLY', 'LOW_STOCK', 'OUT_OF_STOCK', 'EXPIRING_SOON', 'EXPIRED'])` | Filtro opcional para enfocar alertas |
| `expirationWindowDays` | `number?` | `@IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365)` | Ventana de días para alerta "Por Vencer" (default: `30`) |

### 4.3 Reglas de Negocio y Agregaciones (`inventory-consolidated-report.helper.ts`)

1. **Stock Actual por Producto / Variante / Lote:**
   - Consulta `InventoryProductVariant` activos (`variant.deletedAt IS NULL`, `product.deletedAt IS NULL`) con `product`, `product.category` y sus `batches`.
   - Calcula valorización por variante (`roundMoney(currentStock * unitCost)`) y por lote (`roundMoney(availableQuantity * unitCost)`).
   - Clasifica el estado de stock de la variante:
     - `OUT_OF_STOCK`: `currentStock <= 0`
     - `LOW_STOCK`: `currentStock > 0 && currentStock <= minStock`
     - `OK`: `currentStock > minStock`
2. **Alertas de Lotes y Vencimiento:**
   - Evalúa cada lote con `availableQuantity > 0` o `status IN ('EXPIRED', 'QUARANTINE')` respecto a la fecha actual en `America/Caracas` (`todayCaracas`):
     - `EXPIRED`: `batch.status === 'EXPIRED'` o `expirationDate < todayCaracas`
     - `QUARANTINE`: `batch.status === 'QUARANTINE'`
     - `EXPIRING_SOON`: `batch.status === 'ACTIVE'` y `0 <= daysToExpire <= expirationWindowDays`
     - `VALID`: `daysToExpire > expirationWindowDays`
     - `NO_EXPIRY`: `expirationDate == null`
   - Genera lista priorizada de alertas ordenando primero `EXPIRED` → `QUARANTINE` → `EXPIRING_SOON` (`daysToExpire ASC`) y `OUT_OF_STOCK` → `LOW_STOCK`.
3. **Kardex de Movimientos por Rango de Fechas:**
   - Consulta `InventoryMovement` en `[startOfDay(startDate), endOfDay(endDate)]` en `America/Caracas` (aplicando `productType` / `categoryId` si existen), ordenado por `createdAt DESC`.
   - Clasifica los **11 valores** de `InventoryMovementType` (8 de Fase 1 + 3 añadidos en Bloque 2) mediante un mapa exhaustivo `Record<InventoryMovementType, ...>` en dirección contable:
     - **Entradas / Reingresos (+):** `ENTRY_INITIAL`, `ENTRY_PURCHASE`, `ENTRY_ADJUSTMENT`, `ENTRY_RETURN` *(devolución/reverso, Bloque 2)*, `QUARANTINE_OUT` *(liberación de cuarentena a disponible, Bloque 2)*
     - **Salidas / Cuarentena (-):** `EXIT_NURSING_APPLICATION`, `EXIT_DISPENSATION`, `EXIT_EVENTUALITY`, `EXIT_ADJUSTMENT`, `EXIT_EXPIRED`, `QUARANTINE_IN` *(pase a cuarentena desde disponible, Bloque 2)*
   - Calcula resumen del período: `totalEntriesQty`, `totalExitsQty`, `totalReturnsQty`, `totalAdjustmentsInQty`, `totalAdjustmentsOutQty`, `totalQuarantineInQty`, `totalQuarantineOutQty`, `totalEntriesCost`, `totalExitsCost`, y conteo por tipo de movimiento.

### 4.4 Estructura de Salidas

- **Excel (`inventario-consolidado-<startDate>-a-<endDate>.xlsx`) — 3 Pestañas:**
  1. **`Stock Actual`:** Código Producto, Producto, Tipo, Categoría, SKU, Presentación/Concentración, Unidad, Ubicación, Stock Actual, Stock Mínimo, Costo Unitario ($), Valorización ($), Estado Stock, Lotes Activos / Próximo Vencimiento. Incluye fila de Gran Total de valorización.
  2. **`Alertas`:**
     - Bloque A: *Alertas de Stock Mínimo / Agotado* (SKU, Producto, Categoría, Stock Actual, Stock Mínimo, Déficit, Severidad).
     - Bloque B: *Alertas de Lotes Vencidos / Por Vencer / Cuarentena* (SKU, Producto, N° Lote, Marca Comercial, Fecha Vencimiento, Días Restantes, Cant. Disponible, Estado Lote).
  3. **`Kardex de Movimientos`:** Fecha/Hora (Caracas), Tipo de Movimiento (ES), Dirección (`ENTRADA` / `SALIDA`), SKU, Producto, N° Lote, Cantidad, Stock Anterior, Stock Posterior, Costo Unitario ($), Costo Total ($), Motivo / Notas.
- **PDF (`src/pdf/templates/inventory-consolidated.hbs`, `landscape: true`):**
  - Membrete SIRCA, rango del Kardex y filtros, 5 KPI cards (Variantes Activas, Valor Total USD, Variantes Bajo Mínimo/Agotadas, Lotes en Alerta, Movimientos en Período), Sección 1: Resumen de Alertas (Stock + Lotes), Sección 2: Inventario Consolidado por Variante (con detalle de lotes vigentes/alerta), Sección 3: Kardex de Movimientos del Período.

---

## 5. Fix en Detalle de Contratos (`src/reports/reports.service.ts`)

Verificado directamente en [`src/reports/reports.service.ts`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/reports.service.ts#L247-L303):
1. **Formato Bs. en filas de datos (L248):** cambiar `row.getCell(6).numFmt = '$#,##0.00';` por `row.getCell(6).numFmt = '"Bs. "#,##0.00';`.
2. **Formato Bs. en fila Total General (L302):** cambiar `grandTotalRow.getCell(6).numFmt = '$#,##0.00';` por `grandTotalRow.getCell(6).numFmt = '"Bs. "#,##0.00';`.
3. **Alineación de 10 columnas en `renderGrandTotal` (L281–L291):** el array pasado a `ws.addRow([...])` tiene actualmente 9 elementos (falta la celda 10 correspondiente a `NOMBRE DEL ASESOR`). Completar el array a exactamente 10 elementos (`['TOTAL GENERAL', '', sums.monthlyAmountSum, sums.totalFacturaSum, sums.paidAmountUsdSum, sums.paidAmountBsSum, '', '', '', '']`) y aplicar `applyGrandTotalStyle` en las 10 columnas.
4. **Higiene de líneas (`AGENTS.md`):** mover la construcción del libro Excel de `ReportsService` a `src/reports/helpers/contract-report-excel.helper.ts` para reducir `src/reports/reports.service.ts` de 324 líneas a ~140 líneas.

---

## 6. Integración Frontend (`sirca-front-app`)

1. **`ReportsPanel.tsx` (`/dashboard/reportes`):**
   - Añadir las 2 nuevas entradas al listado lateral `REPORTS`:
     - `eventuality-statement`: *"Estado de Cuenta Eventualidades"* (selector de modalidad `GENERAL` / `DETAILED`, selector de contrato con búsqueda, selector dinámico de afiliado del contrato seleccionado, selector de cartera, rango `startDate`/`endDate` y filtro opcional `EventualityType`).
     - `inventory-consolidated`: *"Consolidado de Inventario"* (`startDate`, `endDate`, `productType`, `categoryId`, `alertFilter`).
   - Reutilizar el flujo de descarga binaria existente hacia `/reports/...` (ya cubierto por el rewrite `/reports/:path*` en `next.config.ts`).
   - Extraer los formularios de filtros complejos de los nuevos reportes a subcomponentes (`components/dashboard/reports/EventualityStatementReportFilters.tsx` y `InventoryConsolidatedReportFilters.tsx`) para mantener `ReportsPanel.tsx` limpio y manejable.
2. **`ContractDetails.tsx` (`/dashboard/contratos/[id]`):**
   - Agregar componente modal ligero `ContractEventualityStatementModal.tsx` (evitando engrosar `ContractDetails.tsx`).
   - Botón en la barra superior de acciones del contrato (`<Can any={['read:reports', 'read:eventualities']}>`): **"Estado de Cuenta"** → abre el modal con `contractId` preseleccionado (permite elegir `General` o `Detallado`, rango de fechas opcional y descarga Excel/PDF).
   - Botón de acción rápida en cada fila de la tarjeta **"Afiliados del Contrato"** (`<Can any={['read:reports', 'read:eventualities']}>`): **"Estado de Cuenta del Afiliado"** → abre el mismo modal preseleccionado con `contractId` + `contractPersonId` del afiliado.
3. **`InventoryManager.tsx` (`/dashboard/inventario`):**
   - Agregar botón **"Reporte Consolidado"** (`<Can any={['read:reports', 'read:inventory']}>`) en la barra de acciones superior → abre `InventoryConsolidatedReportModal.tsx` con selector de fechas del Kardex (por defecto inicio del mes actual → hoy), filtro opcional de alertas/tipo y botones Excel / PDF.

---

## 7. Manejo de Errores y Estrategia de Pruebas

- **Errores:** validaciones de DTO con `ValidationPipe`, rangos de fecha inválidos con `BadRequestException` en idioma español, errores de generación PDF capturados y propagados sin bloques `catch` vacíos.
- **Privacidad Cero-PHI:** ningún `Logger` imprime nombres de pacientes, cédulas, diagnósticos ni notas clínicas; solo IDs (`contractId`, `contractPersonId`, `requestId`) y conteos agregados.
- **TDD (`sis-sirca`):**
  - `eventuality-statement.helper.spec.ts`: pruebas puras de `usagePercentage`, `patientExcessAmount` (cerrada vs con reserva), desglose por `EventualityType`, exclusión de `CANCELLED`/`REJECTED`, saldo de apertura con movimientos previos a `startDate` y saldo corrido paso a paso.
  - `inventory-consolidated-report.helper.spec.ts`: pruebas puras de clasificación `OUT_OF_STOCK`/`LOW_STOCK`/`OK`, alertas de vencimiento (`EXPIRED`/`EXPIRING_SOON`/`QUARANTINE`/`VALID`/`NO_EXPIRY`), valorización y totales Kardex.
  - `reports.service.spec.ts`: verificación en ExcelJS del formato `"Bs. "#,##0.00` en columna 6 y 10 celdas en `renderGrandTotal`.
  - Specs unitarios para `EventualityAccountStatementService`, `InventoryConsolidatedReportService`, `EventualityReportsController` y `InventoryReportsController`.
