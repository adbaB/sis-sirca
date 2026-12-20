import ExcelJS from 'exceljs';
import type { InventoryValuationBsReportData } from '../interfaces/inventory-valuation-bs-report.interface';
import { applyDataCellStyle, applyTableHeaderStyle } from '../report-utils';
import { writeInventoryBanner } from './inventory-report-sheets-excel.helper';

const BS_FMT = '#,##0.00';
const QTY_FMT = '#,##0.###';

export function populateValuationMovementsDetailSheet(
  ws: ExcelJS.Worksheet,
  data: InventoryValuationBsReportData,
): void {
  const cols = 10;
  writeInventoryBanner(
    ws,
    'SIRCA - DETALLE DE MOVIMIENTOS EN BOLÍVARES (Bs)',
    `${data.filtersSummary}  |  Generado: ${data.generatedAt}`,
    cols,
  );

  const hdr = ws.addRow([
    'FECHA',
    'ALMACÉN',
    'CÓDIGO',
    'PRODUCTO',
    'N° LOTE',
    'FLUJO',
    'CANTIDAD',
    'COSTO UNIT. (Bs)',
    'TOTAL (Bs)',
    'MOTIVO / NOTA',
  ]);
  hdr.height = 22;
  for (let c = 1; c <= cols; c++) applyTableHeaderStyle(hdr.getCell(c));

  for (const mov of data.movementDetails) {
    const row = ws.addRow([
      mov.dateFormatted,
      mov.warehouseName,
      mov.code,
      mov.productName,
      mov.batchNumber,
      mov.directionLabel,
      mov.quantity,
      mov.unitCostBs,
      mov.totalCostBs,
      mov.reasonOrNotes,
    ]);
    row.height = 20;
    for (let c = 1; c <= cols; c++) applyDataCellStyle(row.getCell(c));
    row.getCell(3).numFmt = '@';
    row.getCell(7).numFmt = QTY_FMT;
    row.getCell(8).numFmt = BS_FMT;
    row.getCell(9).numFmt = BS_FMT;
  }

  ws.columns = [
    { width: 18 },
    { width: 22 },
    { width: 16 },
    { width: 28 },
    { width: 14 },
    { width: 16 },
    { width: 14 },
    { width: 16 },
    { width: 18 },
    { width: 34 },
  ];
}
