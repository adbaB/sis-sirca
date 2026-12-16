import ExcelJS from 'exceljs';
import {
  BatchAlertRow,
  KardexReportRow,
  KardexReportSummary,
  StockAlertRow,
} from '../interfaces/inventory-consolidated-report.interface';
import {
  applyDataCellStyle,
  applyGrandTotalStyle,
  applySectionHeaderStyle,
  applyTableHeaderStyle,
  applyTitleRowStyle,
  BRAND_COLORS,
} from '../report-utils';

const USD_FMT = '$#,##0.00';

export function writeInventoryBanner(
  ws: ExcelJS.Worksheet,
  title: string,
  subtitle: string,
  cols: number,
): void {
  const titleRow = ws.addRow([title]);
  ws.mergeCells(1, 1, 1, cols);
  applyTitleRowStyle(titleRow.getCell(1));
  titleRow.height = 34;

  const infoRow = ws.addRow([subtitle]);
  ws.mergeCells(2, 1, 2, cols);
  infoRow.getCell(1).font = {
    name: 'Calibri',
    size: 10,
    italic: true,
    color: { argb: `FF${BRAND_COLORS.mediumText}` },
  };
  infoRow.height = 20;
  ws.addRow([]);
}

export function populateInventoryAlertsSheet(
  ws: ExcelJS.Worksheet,
  filtersSummary: string,
  generatedAt: string,
  stockAlerts: readonly StockAlertRow[],
  batchAlerts: readonly BatchAlertRow[],
): void {
  const cols = 8;
  writeInventoryBanner(
    ws,
    'SIRCA - ALERTAS DE STOCK Y VENCIMIENTO DE LOTES',
    `${filtersSummary}  |  Generado: ${generatedAt}`,
    cols,
  );

  const secA = ws.addRow(['BLOQUE A: ALERTAS DE STOCK MÍNIMO / AGOTADO']);
  ws.mergeCells(secA.number, 1, secA.number, cols);
  applySectionHeaderStyle(secA.getCell(1));
  secA.height = 22;

  const hdrA = ws.addRow([
    'SKU',
    'PRODUCTO',
    'CATEGORÍA',
    'STOCK ACTUAL',
    'STOCK MÍNIMO',
    'DÉFICIT',
    'SEVERIDAD',
    '',
  ]);
  hdrA.height = 22;
  for (let c = 1; c <= 7; c++) applyTableHeaderStyle(hdrA.getCell(c));

  for (const a of stockAlerts) {
    const row = ws.addRow([
      a.sku,
      a.productName,
      a.categoryName,
      a.currentStock,
      a.minStock,
      a.deficit,
      a.severityLabel,
      '',
    ]);
    row.height = 20;
    for (let c = 1; c <= 7; c++) applyDataCellStyle(row.getCell(c));
  }

  ws.addRow([]);
  const secB = ws.addRow(['BLOQUE B: ALERTAS DE LOTES VENCIDOS / POR VENCER / CUARENTENA']);
  ws.mergeCells(secB.number, 1, secB.number, cols);
  applySectionHeaderStyle(secB.getCell(1));
  secB.height = 22;

  const hdrB = ws.addRow([
    'SKU',
    'PRODUCTO',
    'N° LOTE',
    'MARCA COMERCIAL',
    'FECHA VENCIMIENTO',
    'DÍAS RESTANTES',
    'CANT. DISPONIBLE',
    'ESTADO LOTE',
  ]);
  hdrB.height = 22;
  for (let c = 1; c <= cols; c++) applyTableHeaderStyle(hdrB.getCell(c));

  for (const b of batchAlerts) {
    const row = ws.addRow([
      b.sku,
      b.productName,
      b.batchNumber,
      b.commercialBrand,
      b.expirationDateFormatted,
      b.daysToExpire ?? '-',
      b.availableQuantity,
      b.alertLabel,
    ]);
    row.height = 20;
    for (let c = 1; c <= cols; c++) applyDataCellStyle(row.getCell(c));
  }

  [18, 28, 18, 20, 18, 16, 16, 18].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}

export function populateInventoryKardexSheet(
  ws: ExcelJS.Worksheet,
  startDateFormatted: string,
  endDateFormatted: string,
  generatedAt: string,
  kardexRows: readonly KardexReportRow[],
  s: KardexReportSummary,
): void {
  const cols = 13;
  writeInventoryBanner(
    ws,
    'SIRCA - KARDEX DE MOVIMIENTOS DE INVENTARIO',
    `Período: ${startDateFormatted} al ${endDateFormatted}  |  Generado: ${generatedAt}`,
    cols,
  );

  const hdr = ws.addRow([
    'FECHA / HORA (CARACAS)',
    'ALMACÉN',
    'TIPO DE MOVIMIENTO',
    'DIRECCIÓN',
    'SKU',
    'PRODUCTO',
    'N° LOTE',
    'CANTIDAD',
    'STOCK ANTERIOR',
    'STOCK POSTERIOR',
    'COSTO UNITARIO ($)',
    'COSTO TOTAL ($)',
    'MOTIVO / NOTAS',
  ]);
  hdr.height = 24;
  for (let c = 1; c <= cols; c++) applyTableHeaderStyle(hdr.getCell(c));

  for (const k of kardexRows) {
    const row = ws.addRow([
      k.dateFormatted,
      k.warehouseName ?? '-',
      k.movementTypeLabel,
      k.direction,
      k.sku,
      k.productName,
      k.batchNumber,
      k.quantity,
      k.stockBefore,
      k.stockAfter,
      k.unitCost,
      k.totalCost,
      k.reasonOrNotes,
    ]);
    row.height = 20;
    for (let c = 1; c <= cols; c++) applyDataCellStyle(row.getCell(c));
    row.getCell(11).numFmt = USD_FMT;
    row.getCell(12).numFmt = USD_FMT;
  }

  const totalRow = ws.addRow([
    `RESUMEN: ${s.totalMovements} movs | Entradas: ${s.totalEntriesQty} ($${s.totalEntriesCost.toFixed(2)}) | Salidas: ${s.totalExitsQty} ($${s.totalExitsCost.toFixed(2)})`,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ]);
  ws.mergeCells(totalRow.number, 1, totalRow.number, cols);
  totalRow.height = 24;
  for (let c = 1; c <= cols; c++) applyGrandTotalStyle(totalRow.getCell(c), 'left');

  [22, 22, 24, 12, 18, 28, 16, 12, 14, 14, 18, 18, 32].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}
