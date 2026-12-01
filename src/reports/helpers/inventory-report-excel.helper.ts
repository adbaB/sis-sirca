import ExcelJS from 'exceljs';
import {
  BatchAlertRow,
  ConsolidatedStockRow,
  KardexReportRow,
  KardexReportSummary,
  StockAlertRow,
} from '../interfaces/inventory-consolidated-report.interface';
import {
  applyDataCellStyle,
  applyGrandTotalStyle,
  applyTableHeaderStyle,
  createWorkbook,
  finishWorkbook,
} from '../report-utils';
import {
  populateInventoryAlertsSheet,
  populateInventoryKardexSheet,
  writeInventoryBanner,
} from './inventory-report-sheets-excel.helper';

export interface InventoryConsolidatedExcelInput {
  readonly startDateFormatted: string;
  readonly endDateFormatted: string;
  readonly filtersSummary: string;
  readonly generatedAt: string;
  readonly stockRows: readonly ConsolidatedStockRow[];
  readonly stockAlerts: readonly StockAlertRow[];
  readonly batchAlerts: readonly BatchAlertRow[];
  readonly kardexRows: readonly KardexReportRow[];
  readonly kardexSummary: KardexReportSummary;
  readonly totalValuationUsd: number;
}

const USD_FMT = '$#,##0.00';

function populateStockSheet(ws: ExcelJS.Worksheet, input: InventoryConsolidatedExcelInput): void {
  const cols = 14;
  writeInventoryBanner(
    ws,
    'SIRCA - INVENTARIO CONSOLIDADO (STOCK ACTUAL)',
    `${input.filtersSummary}  |  Generado: ${input.generatedAt}`,
    cols,
  );

  const headerRow = ws.addRow([
    'CÓDIGO PRODUCTO',
    'PRODUCTO',
    'TIPO',
    'CATEGORÍA',
    'SKU',
    'PRESENTACIÓN / CONCENTRACIÓN',
    'UNIDAD',
    'UBICACIÓN',
    'STOCK ACTUAL',
    'STOCK MÍNIMO',
    'COSTO UNITARIO ($)',
    'VALORIZACIÓN ($)',
    'ESTADO STOCK',
    'LOTES ACTIVOS / PRÓX. VENCIMIENTO',
  ]);
  headerRow.height = 24;
  for (let c = 1; c <= cols; c++) applyTableHeaderStyle(headerRow.getCell(c));

  let totalStock = 0;
  for (const r of input.stockRows) {
    const row = ws.addRow([
      r.productCode,
      r.productName,
      r.productTypeLabel,
      r.categoryName,
      r.sku,
      r.presentationLabel,
      r.unitOfMeasure,
      r.storageLocation,
      r.currentStock,
      r.minStock,
      r.unitCost,
      r.valuationUsd,
      r.stockAlertLabel,
      r.activeBatchesSummary,
    ]);
    row.height = 20;
    for (let c = 1; c <= cols; c++) applyDataCellStyle(row.getCell(c));
    row.getCell(9).alignment = { horizontal: 'right' };
    row.getCell(10).alignment = { horizontal: 'right' };
    row.getCell(11).alignment = { horizontal: 'right' };
    row.getCell(11).numFmt = USD_FMT;
    row.getCell(12).alignment = { horizontal: 'right' };
    row.getCell(12).numFmt = USD_FMT;
    totalStock += r.currentStock;
  }

  const totalRow = ws.addRow([
    'TOTAL GENERAL',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    totalStock,
    '',
    '',
    input.totalValuationUsd,
    '',
    '',
  ]);
  ws.mergeCells(totalRow.number, 1, totalRow.number, 8);
  totalRow.height = 24;
  for (let c = 1; c <= cols; c++)
    applyGrandTotalStyle(totalRow.getCell(c), c === 1 ? 'left' : 'right');
  totalRow.getCell(12).numFmt = USD_FMT;

  [16, 28, 16, 18, 18, 24, 12, 16, 14, 14, 18, 18, 14, 28].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}

/** Construye el Excel Consolidado de Inventario con 3 pestañas: Stock Actual, Alertas y Kardex. */
export async function buildInventoryConsolidatedExcel(
  input: InventoryConsolidatedExcelInput,
): Promise<Buffer> {
  const { workbook, ws } = createWorkbook('Stock Actual');
  populateStockSheet(ws, input);

  const alertsSheet = workbook.addWorksheet('Alertas', {
    properties: { defaultColWidth: 16 },
    pageSetup: { orientation: 'landscape', fitToPage: true },
  });
  populateInventoryAlertsSheet(
    alertsSheet,
    input.filtersSummary,
    input.generatedAt,
    input.stockAlerts,
    input.batchAlerts,
  );

  const kardexSheet = workbook.addWorksheet('Kardex de Movimientos', {
    properties: { defaultColWidth: 16 },
    pageSetup: { orientation: 'landscape', fitToPage: true },
  });
  populateInventoryKardexSheet(
    kardexSheet,
    input.startDateFormatted,
    input.endDateFormatted,
    input.generatedAt,
    input.kardexRows,
    input.kardexSummary,
  );

  return finishWorkbook(workbook);
}
