# Backlog Diferido — Revisión Integral del Reporte de Comisiones SIP

- **Fecha de registro:** 2026-11-26
- **Estado:** Diferido explícitamente por decisión del usuario (para abordar en una iteración funcional dedicada de Comisiones SIP).
- **Archivos auditados:**
  - [`src/reports/sip-commissions.service.ts`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts)
  - [`src/pdf/templates/sip-commissions.hbs`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/pdf/templates/sip-commissions.hbs)
  - [`src/reports/sip-commissions.service.spec.ts`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.spec.ts)

---

## 1. Resumen Ejecutivo

Durante la auditoría integral previa a la planificación de pendientes, se detectaron **6 bugs/discrepancias** de cálculo, filtrado y maquetación en `SipCommissionsService` y su plantilla PDF `sip-commissions.hbs`. Por instrucción del usuario, no se modificarán en el Bloque 5 y quedan documentados aquí para cuando se defina el nuevo criterio funcional de comisiones.

---

## 2. Catálogo de Bugs y Discrepancias Auditadas

### Bug 1 — Inclusión de facturas `PARTIAL` / `CANCELLED` al 100% sin validar `inv.status = 'PAID'` ni retenciones ISLR
- **Ubicación:** [`sip-commissions.service.ts`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L191-L213)
- **Evidencia en código:** La consulta SQL une `invoice_lines il` con `invoices inv` y con la subconsulta agregada `pay` (`FROM payments WHERE status = 'COMPLETED'`), pero **no filtra `inv.status = 'PAID'`** ni descuenta/ajusta por retenciones ISLR (`contracts.retention_percentage`).
- **Impacto:** Cualquier factura con estado `PARTIAL` (pago parcial/abono incompleto) o `CANCELLED` que conserve un registro de pago `COMPLETED` previo entra al reporte y comisiona el **100%** de `p.commission_amount` y `plan_amount`. Asimismo, las facturas liquidadas mediante retención ISLR no reflejan diferencia entre base bruta y monto neto cobrado.

### Bug 2 — Gran Total de Hoja 2 (Excel) y PDF omite totales de *Comisión Asesor* e *Importe Mensual*, y desalinea columnas en Excel
- **Ubicación:** [`sip-commissions.service.ts`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L637-L639) y [`L903-L975`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L903-L975); [`sip-commissions.hbs`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/pdf/templates/sip-commissions.hbs#L339-L355)
- **Evidencia en código:**
  - En la **Hoja 2 (`Detalle de Afiliados`)**, la tabla tiene **13 columnas** donde col 8 = `IMPORTE MENSUAL`, col 9 = `COMISIÓN PLAN`, col 10 = `COMISIÓN ASESOR ($)` y col 13 = `FECHA OPERACIÓN`.
  - Sin embargo, la línea 638 invoca `this.renderExcelGrandTotal(wsDetails, 13, report, detailRowIdx)`, el cual fusiona las columnas `1..12` (`mergeCells(currentRow, 1, currentRow, totalCols - 1)`) y escribe `report.grandTotalCommission` (suma de `COMISIÓN PLAN`) en la **columna 13** (debajo de `FECHA OPERACIÓN`, completamente desalineado).
  - Además, tanto el Gran Total de Hoja 2 en Excel como la caja `Grand Total Box Detalle` en `sip-commissions.hbs` omiten los totales consolidados de **Importe Mensual** y de **Comisión Asesor ($)** (estos solo se suman como subtotales por sección en `writeDetailsSection` y `formattedSections`, nunca en el Gran Total).

### Bug 3 — `MAX(payment_date)` y `MAX(operation_date)` independientes en subconsulta de `payments`
- **Ubicación:** [`sip-commissions.service.ts`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L200-L212)
- **Evidencia en código:**
  ```sql
  SELECT invoice_id,
         MAX(payment_date) AS payment_date,
         MAX(operation_date) AS operation_date
  FROM payments
  WHERE status = 'COMPLETED' AND deleted_at IS NULL
  GROUP BY invoice_id
  ```
- **Impacto:** Cuando una factura tiene más de un pago `COMPLETED` (por ejemplo, dos abonos o pago + retención), `MAX(payment_date)` y `MAX(operation_date)` se calculan de forma independiente y pueden mezclar fechas de transacciones distintas. Si el último abono tiene `operation_date = NULL`, `MAX(operation_date)` toma la fecha de un pago anterior más viejo y el `COALESCE(pay.operation_date, pay.payment_date)` en las líneas 211–212 puede clasificar la factura en una ventana mensual errónea o desactualizada respecto a la fecha en que realmente se completó el pago.

### Bug 4 — Redondeo en punto flotante en cálculos y sumatorias
- **Ubicación:** [`sip-commissions.service.ts`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L267), [`L443`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L443), [`L476`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L476), [`L502`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L502), [`L771-L773`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L771-L773) y [`L1182-L1190`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L1182-L1190)
- **Evidencia en código:** Cálculos como `planAmount * (advCommissionPct / 100)`, `group.commissionAmount * totalAffiliates` y sumas acumuladas (`+=`, `.reduce`) operan en aritmética binaria IEEE-754 sin redondeo por línea a 2 decimales (`roundMoney`).
- **Impacto:** Al formatear cada fila a `.toFixed(2)` en PDF/Excel, la suma visual de los importes individuales puede discrepar por ±$0.01 respecto al subtotal de sección o al gran total acumulado.

### Bug 5 — Conteo fijo `1 AS affiliate_count` en consulta SQL
- **Ubicación:** [`sip-commissions.service.ts`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L184) y [`L428`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L428)
- **Evidencia en código:** El `SELECT` fija literalmente `1 AS affiliate_count` por cada fila de `invoice_lines`.
- **Impacto:** Asume una relación estricta 1:1 entre línea de factura y afiliado. Si existen líneas agrupadas, ajustes o cargos corporativos con múltiples beneficiarios o líneas sin `person_id` asociado, el conteo de afiliados y el cálculo de `totalCommission = commissionAmount * totalAffiliates` quedan forzados a `1` por línea en lugar de derivarse del conteo real de afiliados o de la regla de negocio correspondiente.

### Bug 6 — Exclusión de contratos `INACTIVE` con pagos completados en la ventana
- **Ubicación:** [`sip-commissions.service.ts`](file:///c:/Users/User/Proyectos/sirca/sis-sirca/src/reports/sip-commissions.service.ts#L208)
- **Evidencia en código:** `WHERE c.status IN ('ACTIVE', 'SUSPENDED')`
- **Impacto:** Si un contrato pagó válidamente su factura dentro de la ventana de corte (`queryStart..queryEnd`) y posteriormente fue pasado a estado `INACTIVE` antes de emitir el reporte mensual, sus líneas pagadas desaparecen del cálculo de comisiones SIP aunque el dinero sí ingresó en el período.

---

## 3. Preguntas Abiertas de Negocio (A Resolver Antes de Implementar)

Antes de redactar el Spec/Plan de corrección de Comisiones SIP, negocio debe confirmar los siguientes puntos:

1. **Criterio de comisionamiento de facturas (`PAID` vs `PARTIAL`):**
   - ¿Solo deben comisionar las facturas en estado `PAID` (liquidadas al 100%) o también deben incluirse abonos parciales de forma proporcional al monto pagado?
2. **Base de cálculo ante retención ISLR:**
   - Para contratos con `retentionPercentage > 0`, ¿la comisión del plan (`p.commission_amount`) y la comisión del asesor (`advisor_commission_percentage`) se calculan sobre el **importe bruto** del plan o sobre el **neto cobrado** tras descontar la retención?
3. **Gran Total en Hoja 2 (`Detalle de Afiliados`) y sección detalle del PDF:**
   - ¿Qué totales debe mostrar el bloque de Gran Total en Hoja 2: (a) suma de *Importe Mensual*, *Comisión Plan* y *Comisión Asesor ($)* alineados en sus columnas 8, 9 y 10 en Excel, o (b) un cuadro resumen adicional?
4. **Fecha efectiva en facturas con múltiples pagos `COMPLETED`:**
   - Cuando una factura se paga en dos o más partes dentro de meses distintos, ¿la fecha efectiva que determina el período de comisión es la fecha de operación/pago del **último pago que completa la factura** (`PAID`)?
5. **Contratos `INACTIVE` y `is_internal_staff` (Bloque 3):**
   - ¿Deben incluirse los contratos `INACTIVE` que registraron pagos completados dentro de la ventana de corte?
   - Confirmar que contratos internos SIRCA (`is_internal_staff` / `is_billing_exempt = true` del Bloque 3) queden explícitamente excluidos.
6. **Contratos Corporativos (`CORPORATE`, Bloque 4) y `affiliate_count`:**
   - En contratos corporativos con múltiples beneficiarios, ¿cómo se estructura `invoice_lines` (1 línea por afiliado vs 1 línea agrupada)? ¿Debe mantenerse `1` por línea individual o calcularse según cantidad/afiliados vinculados?
