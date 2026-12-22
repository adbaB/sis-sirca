# Especificación de Diseño: Campo de Cantidad de Beneficiarios en el Reporte de Detalle de Contratos

**Fecha:** 2026-12-20  
**Estado:** Borrador para revisión  
**Repositorios afectados:** `sis-sirca` (backend), `sirca-front-app` (frontend)

---

## 1. Contexto y Objetivo

En el Reporte de Proyección de Ingresos (`ProjectionReportService`), cada miembro de un contrato lleva un indicador numérico de beneficiario (`1` si tiene cobertura como `AFILIADO` y `0` si es únicamente `TITULAR`).

El **Reporte de Detalle de Contratos** (`ReportsService.getContractDetailReport`) tiene una granularidad de **una fila por contrato/factura** del mes seleccionado. Se requiere agregar una nueva columna que muestre la **suma del identificador de beneficiario por contrato** —es decir, la cantidad total de beneficiarios (`role === PersonRole.AFILIADO`) activos en cada contrato (por ejemplo: `0` si solo tiene titular, `3` si tiene 3 beneficiarios, `30` si tiene 30 beneficiarios).

El campo debe mostrarse tanto en la exportación a **Excel (.xlsx)** como en la exportación a **PDF (.pdf)**, e incluir la suma acumulada de beneficiarios en la fila `TOTAL GENERAL` del Excel.

---

## 2. Regla de Cálculo

En `ReportsService.getContractDetailReport(year, month)` (`src/reports/reports.service.ts`), la consulta `invoiceRepository.find` ya carga las relaciones `contract.contractPersons` y `contract.contractPersons.person` (excluyendo automáticamente registros `contract_persons` con `deleted_at IS NOT NULL` mediante `@DeleteDateColumn`).

Para cada factura/contrato:

```typescript
const beneficiariesCount = (contract.contractPersons ?? []).reduce(
  (sum, cp) => sum + (cp.person != null && cp.role === PersonRole.AFILIADO ? 1 : 0),
  0,
);
```

### Casos cubiertos
- **Miembro con `role === PersonRole.AFILIADO` y `person != null`:** aporta `1` (incluyendo cuando ese mismo miembro es el responsable de facturación `isBillingOwner = true`).
- **Miembro con `role === PersonRole.TITULAR`:** aporta `0`.
- **Registro cuya persona fue eliminada lógicamente (`person == null`):** aporta `0`, manteniendo paridad con `JOIN persons p ... AND p.deleted_at IS NULL` usado en `ProjectionReportService`.
- **Contrato sin `contractPersons` o solo con `TITULAR`:** devuelve `0`.

---

## 3. Diseño por Componente

### 3.1 Modelo de fila (`sis-sirca/src/reports/reports.service.ts`)
- Importar `PersonRole` desde `../contracts/entities/contract-person.entity`.
- Agregar `beneficiariesCount: number;` a la interfaz `ContractReportRow`.
- Incluir `beneficiariesCount` en el objeto retornado por `getContractDetailReport`.

### 3.2 Exportación a Excel (`sis-sirca/src/reports/reports.service.ts`)
- Actualizar `totalCols` de `11` a `12`.
- Insertar la columna `BENEFICIARIOS` en la **columna 4** (inmediatamente después de `ESTADO CONTRATO`):

| Col | Encabezado | Ancho | Alineación | Formato |
|---:|---|---:|---|---|
| 1 | `CÓDIGO CONTRATO` | 18 | `center` | texto |
| 2 | `TITULAR` | 35 | `left` | texto |
| 3 | `ESTADO CONTRATO` | 18 | `center` | texto |
| 4 | `BENEFICIARIOS` | 16 | `center` | `#,##0` |
| 5 | `MONTO MENSUAL ($)` | 20 | `right` | `$#,##0.00` |
| 6 | `TOTAL FACTURA ($)` | 20 | `right` | `$#,##0.00` |
| 7 | `MONTO PAGADO ($)` | 20 | `right` | `$#,##0.00` |
| 8 | `MONTO PAGADO (Bs)` | 20 | `right` | `$#,##0.00` |
| 9 | `ESTADO FACTURA` | 18 | `center` | texto |
| 10 | `PAGADO` | 10 | `center` | texto (`Sí`/`No`) |
| 11 | `FECHA DE PAGO` | 16 | `center` | fecha |
| 12 | `NOMBRE DEL ASESOR` | 35 | `left` | texto |

- **`renderDataRows`**:
  - Insertar `r.beneficiariesCount` en la posición 4 de `rowData`.
  - Acumular y devolver `beneficiariesCountSum` junto a las 4 sumas monetarias existentes.
  - Actualizar los índices de alineación y `numFmt` para reflejar el desplazamiento de columnas (`4` → `BENEFICIARIOS`, `5..8` → montos, `9..11` → estado/pagado/fecha, `12` → asesor con alineación `left`).
- **`renderGrandTotal`**:
  - Construir la fila con las 12 columnas completas:
    `['TOTAL GENERAL', '', '', sums.beneficiariesCountSum, sums.monthlyAmountSum, sums.totalFacturaSum, sums.paidAmountUsdSum, sums.paidAmountBsSum, '', '', '', '']`.
  - Mantener el merge de columnas `1–3` para la etiqueta `TOTAL GENERAL`.
  - Aplicar `applyGrandTotalStyle`:
    - Columna `1`: `'left'`
    - Columna `4`: `'center'` y `numFmt = '#,##0'`
    - Resto de columnas: `'right'`, con `numFmt = '$#,##0.00'` en columnas `5–8`.

### 3.3 Exportación a PDF (`sis-sirca/src/pdf/templates/contract-report.hbs`)
- En `<thead>`, agregar `<th class="text-center">Beneficiarios</th>` inmediatamente después de `<th class="text-center">Estado Contrato</th>`.
- En `<tbody>`, agregar `<td class="text-center">{{ beneficiariesCount }}</td>` inmediatamente después de la celda de `contractStatus`.
- No se requiere cambiar la firma ni la llamada de `generatePdf`, ya que `rows` contiene `beneficiariesCount` directamente.

### 3.4 Frontend (`sirca-front-app/components/dashboard/reports/ReportsPanel.tsx`)
- Actualizar únicamente el texto descriptivo `longDesc` del elemento `contracts-detail` en `REPORTS` para mencionar la cantidad de beneficiarios:
  > *"Consolida los contratos de un mes seleccionado (activos y suspendidos por defecto, con opción de incluir inactivos). Muestra el titular principal, estado del contrato, cantidad de beneficiarios, monto mensual a pagar, total facturado, montos pagados en USD ($) y bolívares (Bs), estado de la factura (PAGADA/PENDIENTE) y la fecha de conciliación."*
- Los endpoints (`/reports/contracts/excel` y `/reports/contracts/pdf`) y los filtros (`year`, `month`, `includeInactive`) no cambian.

---

## 4. Pruebas y Verificación

### 4.1 Pruebas unitarias nuevas (`sis-sirca/src/reports/reports.service.spec.ts`)
1. **`getContractDetailReport`**:
   - Contrato con 1 `TITULAR` y 3 `AFILIADO` → `beneficiariesCount = 3`.
   - Contrato donde el responsable de pago (`isBillingOwner = true`) tiene `role = AFILIADO` junto con 2 `AFILIADO` adicionales → `beneficiariesCount = 3`.
   - Contrato con solo 1 `TITULAR` (sin `AFILIADO`) → `beneficiariesCount = 0`.
   - Contrato con 30 `AFILIADO` → `beneficiariesCount = 30`.
   - Contrato que incluye un `ContractPerson` con `person: null` (soft-deleted) y `role = AFILIADO` → excluido del conteo.
2. **`generateExcel`**:
   - Leer el buffer generado con `ExcelJS.Workbook().xlsx.load(buffer)`.
   - Verificar que la hoja `Contratos` tiene 11 columnas y que la columna 3 tiene el encabezado `BENEFICIARIOS`.
   - Verificar los valores de `BENEFICIARIOS` en las filas de datos y el desplazamiento correcto de los montos (columnas 4–7) y asesor (columna 11).
   - Verificar que la fila `TOTAL GENERAL` suma correctamente `beneficiariesCountSum` en la columna 3 y mantiene las sumas monetarias en columnas 4–7.
3. **`generatePdf`**:
   - Verificar que `pdfService.generatePdf` se invoca con el template `'contract-report'` y que cada elemento de `rows` incluye `beneficiariesCount`.

### 4.2 Verificación de regresión
- Ejecutar `npm test` (o `npx jest src/reports/`) y `npm run build` en `sis-sirca`.
- Ejecutar `npm run build` / verificación de tipos en `sirca-front-app`.
