import ExcelJS from 'exceljs';
import type {
  InventoryValuationBsReportData,
  InventoryValuationBsVariantRow,
} from '../interfaces/inventory-valuation-bs-report.interface';
import {
  applyDataCellStyle,
  applyGrandTotalStyle,
  applyTableHeaderStyle,
  createWorkbook,
  finishWorkbook,
  thinBorder,
} from '../report-utils';
import { populateValuationMovementsDetailSheet } from './inventory-valuation-bs-movements-excel.helper';

const BS_FMT = '#,##0.00';
const QTY_FMT = '#,##0.###';
const TOTAL_COLS = 15;
const QTY_COLS = [3, 6, 9, 12, 14] as const;
const BS_COLS = [4, 5, 7, 8, 10, 11, 13, 15] as const;
const TOTAL_QTY_COLS = [3, 6, 9, 12, 14] as const;
const TOTAL_BS_COLS = [5, 8, 11, 13, 15] as const;

function writeArt177FiscalHeader(
  ws: ExcelJS.Worksheet,
  data: InventoryValuationBsReportData,
): void {
  const r1 = ws.addRow([]);
  r1.getCell(1).value = `EMPRESA: ${data.fiscalHeader.companyName}`;
  r1.getCell(9).value = data.headerPeriodLabel;
  ws.mergeCells(1, 1, 1, 8);
  ws.mergeCells(1, 9, 1, TOTAL_COLS);
  r1.getCell(1).font = { name: 'Arial', size: 11, bold: true };
  r1.getCell(9).font = { name: 'Arial', size: 11, bold: true };
  r1.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' };
  r1.height = 18;

  const r2 = ws.addRow([]);
  r2.getCell(1).value = `RIF: ${data.fiscalHeader.rif}`;
  r2.getCell(9).value = `Almacén: ${data.warehouseLabel}`;
  ws.mergeCells(2, 1, 2, 8);
  ws.mergeCells(2, 9, 2, TOTAL_COLS);
  r2.getCell(1).font = { name: 'Arial', size: 10, bold: true };
  r2.getCell(9).font = { name: 'Arial', size: 10, bold: true };
  r2.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' };
  r2.height = 17;

  const r3 = ws.addRow([]);
  r3.getCell(1).value = `Dirección: ${data.fiscalHeader.address}`;
  ws.mergeCells(3, 1, 3, TOTAL_COLS);
  r3.getCell(1).font = { name: 'Arial', size: 10, bold: true };
  r3.height = 17;

  const r4 = ws.addRow([]);
  r4.getCell(1).value = data.fiscalHeader.legalTitle;
  ws.mergeCells(4, 1, 4, TOTAL_COLS);
  r4.getCell(1).font = { name: 'Arial', size: 11, bold: true };
  r4.height = 19;

  const r5 = ws.addRow([]);
  r5.height = 8;
}

function writeArt177TableHeader(ws: ExcelJS.Worksheet): void {
  const grpRow = ws.addRow([
    'ARTÍCULO',
    '',
    'Existencia Inicial',
    '',
    '',
    'ENTRADAS',
    '',
    '',
    'SALIDAS',
    '',
    '',
    'AUTOCONSUMO',
    '',
    'Existencia Final',
    '',
  ]);
  grpRow.height = 20;
  for (const [startCol, endCol] of [
    [1, 2],
    [3, 5],
    [6, 8],
    [9, 11],
    [12, 13],
    [14, 15],
  ] as const) {
    ws.mergeCells(6, startCol, 6, endCol);
  }
  for (let c = 1; c <= TOTAL_COLS; c++) {
    const cell = grpRow.getCell(c);
    cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF1E293B' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2F0D9' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = thinBorder('94A3B8');
  }

  const colHdr = ws.addRow([
    'CODIGO',
    'DESCRIPCIÓN',
    'Cant.',
    'Costo U',
    'Monto Bs.',
    'Cant.',
    'Costo U',
    'Monto Bs.',
    'Cant.',
    'Costo U',
    'Monto Bs.',
    'Cant',
    'Monto Bs.',
    'Cant.',
    'Monto Bs.',
  ]);
  colHdr.height = 22;
  for (let c = 1; c <= TOTAL_COLS; c++) {
    const cell = colHdr.getCell(c);
    applyTableHeaderStyle(cell);
    cell.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF1E293B' } };
  }
}

function appendArt177DataRow(ws: ExcelJS.Worksheet, item: InventoryValuationBsVariantRow): void {
  const row = ws.addRow([]);
  const r = row.number;
  row.height = 19;

  const hasOpening = item.openingStock > 0;
  const hasEntries = item.entriesQty > 0;
  const costRefCol = hasOpening ? 'D' : hasEntries ? 'G' : null;

  row.getCell(1).value = item.code;
  row.getCell(2).value = item.description;
  row.getCell(3).value = item.openingStock;
  row.getCell(4).value = item.openingUnitCostBs;
  row.getCell(5).value = { formula: `C${r}*D${r}`, result: item.openingValueBs };
  row.getCell(6).value = item.entriesQty;
  row.getCell(7).value = item.entriesUnitCostBs;
  row.getCell(8).value = { formula: `F${r}*G${r}`, result: item.entriesValueBs };
  row.getCell(9).value = item.exitsQty;
  row.getCell(10).value =
    item.exitsQty > 0
      ? costRefCol
        ? { formula: `${costRefCol}${r}`, result: item.exitsUnitCostBs }
        : item.exitsUnitCostBs
      : 0;
  row.getCell(11).value = { formula: `I${r}*J${r}`, result: item.exitsValueBs };
  row.getCell(12).value = item.selfConsumptionQty;
  row.getCell(13).value = costRefCol
    ? { formula: `L${r}*${costRefCol}${r}`, result: item.selfConsumptionValueBs }
    : { formula: `L${r}*J${r}`, result: item.selfConsumptionValueBs };
  row.getCell(14).value = { formula: `C${r}+F${r}-I${r}-L${r}`, result: item.closingStock };
  row.getCell(15).value = costRefCol
    ? { formula: `N${r}*${costRefCol}${r}`, result: item.closingValueBs }
    : 0;

  for (let c = 1; c <= TOTAL_COLS; c++) {
    const cell = row.getCell(c);
    applyDataCellStyle(cell);
    cell.font = { name: 'Arial', size: 8.5 };
    cell.alignment = {
      horizontal: c <= 2 ? 'left' : 'right',
      vertical: 'middle',
    };
    if (item.isNewEntryInPeriod) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF9DB' } };
    }
  }
  row.getCell(1).numFmt = '@';
  for (const c of QTY_COLS) row.getCell(c).numFmt = QTY_FMT;
  for (const c of BS_COLS) row.getCell(c).numFmt = BS_FMT;
}

function appendArt177TotalsRow(
  ws: ExcelJS.Worksheet,
  data: InventoryValuationBsReportData,
  lastDataRow: number,
): void {
  const s = data.summary;
  const hasRows = data.rows.length > 0;
  const totalRow = ws.addRow([]);
  totalRow.height = 22;

  totalRow.getCell(1).value = 'TOTALES';
  totalRow.getCell(2).value = `${s.totalLayers} lote(s) / ${s.totalVariants} producto(s)`;

  const sumFormula = (colLetter: string, result: number) =>
    hasRows ? { formula: `SUM(${colLetter}8:${colLetter}${lastDataRow})`, result } : 0;

  totalRow.getCell(3).value = sumFormula('C', s.totalOpeningStock);
  totalRow.getCell(4).value = '';
  totalRow.getCell(5).value = sumFormula('E', s.totalOpeningValueBs);
  totalRow.getCell(6).value = sumFormula('F', s.totalEntriesQty);
  totalRow.getCell(7).value = '';
  totalRow.getCell(8).value = sumFormula('H', s.totalEntriesValueBs);
  totalRow.getCell(9).value = sumFormula('I', s.totalExitsQty);
  totalRow.getCell(10).value = '';
  totalRow.getCell(11).value = sumFormula('K', s.totalExitsValueBs);
  totalRow.getCell(12).value = sumFormula('L', s.totalSelfConsumptionQty);
  totalRow.getCell(13).value = sumFormula('M', s.totalSelfConsumptionValueBs);
  totalRow.getCell(14).value = sumFormula('N', s.totalClosingStock);
  totalRow.getCell(15).value = sumFormula('O', s.totalClosingValueBs);

  for (let c = 1; c <= TOTAL_COLS; c++) {
    applyGrandTotalStyle(totalRow.getCell(c), c <= 2 ? 'left' : 'right');
  }
  for (const c of TOTAL_QTY_COLS) totalRow.getCell(c).numFmt = QTY_FMT;
  for (const c of TOTAL_BS_COLS) totalRow.getCell(c).numFmt = BS_FMT;
}

function populateArt177Sheet(ws: ExcelJS.Worksheet, data: InventoryValuationBsReportData): void {
  writeArt177FiscalHeader(ws, data);
  writeArt177TableHeader(ws);
  for (const item of data.rows) {
    appendArt177DataRow(ws, item);
  }
  const lastDataRow = 7 + data.rows.length;
  ws.autoFilter = `A7:O${Math.max(7, lastDataRow)}`;
  appendArt177TotalsRow(ws, data, lastDataRow);

  ws.columns = [
    { width: 15 },
    { width: 38 },
    { width: 10 },
    { width: 12 },
    { width: 15 },
    { width: 10 },
    { width: 12 },
    { width: 15 },
    { width: 10 },
    { width: 12 },
    { width: 15 },
    { width: 10 },
    { width: 14 },
    { width: 11 },
    { width: 16 },
  ];
}

export async function buildInventoryValuationBsExcel(
  data: InventoryValuationBsReportData,
): Promise<Buffer> {
  const { workbook, ws: sheetArt177 } = createWorkbook(data.sheetName);
  sheetArt177.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
  populateArt177Sheet(sheetArt177, data);

  const sheetMovements = workbook.addWorksheet('Detalle Movimientos (Bs)', {
    properties: { defaultColWidth: 16 },
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1 },
  });
  populateValuationMovementsDetailSheet(sheetMovements, data);

  return finishWorkbook(workbook);
}
