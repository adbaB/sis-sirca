import ExcelJS from 'exceljs';
import {
  applyDataCellStyle,
  applyGrandTotalStyle,
  applyTableHeaderStyle,
  applyTitleRowStyle,
  BRAND_COLORS,
  createWorkbook,
  finishWorkbook,
  getGeneratedAtTimestamp,
} from '../report-utils';

export interface ContractReportRow {
  readonly contractCode: string;
  readonly titular: string;
  readonly monthlyAmount: number;
  readonly totalAmount: number;
  readonly paidAmountUsd: number;
  readonly paidAmountBs: number;
  readonly invoiceStatus: string;
  readonly isPaid: boolean;
  readonly paymentDate: string | null;
  readonly advisorName: string;
  readonly monthlyAmountFormatted: string;
  readonly totalAmountFormatted: string;
  readonly paidAmountUsdFormatted: string;
  readonly paidAmountBsFormatted: string;
  readonly statusClass: string;
}

interface ContractReportSums {
  monthlyAmountSum: number;
  totalFacturaSum: number;
  paidAmountUsdSum: number;
  paidAmountBsSum: number;
}

const TOTAL_COLS = 10;
const USD_FMT = '$#,##0.00';
const BS_FMT = '"Bs. "#,##0.00';
const COL_WIDTHS = [18, 35, 20, 20, 20, 20, 18, 10, 16, 35];

function renderTitleAndSubheaders(ws: ExcelJS.Worksheet, monthLabel: string, year: number): void {
  const titleRow = ws.addRow([
    `REPORTE DE DETALLE DE CONTRATOS - ${monthLabel.toUpperCase()} ${year}`,
  ]);
  ws.mergeCells(1, 1, 1, TOTAL_COLS);
  applyTitleRowStyle(titleRow.getCell(1));
  titleRow.height = 40;

  const infoRow = ws.addRow([`Generado: ${getGeneratedAtTimestamp()}`]);
  ws.mergeCells(2, 1, 2, TOTAL_COLS);
  infoRow.getCell(1).font = {
    name: 'Calibri',
    size: 10,
    italic: true,
    color: { argb: `FF${BRAND_COLORS.mediumText}` },
  };
  infoRow.height = 20;
  ws.addRow([]);
}

function renderTableHeaders(ws: ExcelJS.Worksheet): void {
  const headers = [
    'CÓDIGO CONTRATO',
    'TITULAR',
    'MONTO MENSUAL ($)',
    'TOTAL FACTURA ($)',
    'MONTO PAGADO ($)',
    'MONTO PAGADO (Bs)',
    'ESTADO FACTURA',
    'PAGADO',
    'FECHA DE PAGO',
    'NOMBRE DEL ASESOR',
  ];
  const headerRow = ws.addRow(headers);
  headerRow.height = 24;
  for (let c = 1; c <= TOTAL_COLS; c++) {
    applyTableHeaderStyle(headerRow.getCell(c));
  }
}

function renderDataRows(
  ws: ExcelJS.Worksheet,
  rows: readonly ContractReportRow[],
): ContractReportSums {
  const sums: ContractReportSums = {
    monthlyAmountSum: 0,
    totalFacturaSum: 0,
    paidAmountUsdSum: 0,
    paidAmountBsSum: 0,
  };

  for (const r of rows) {
    const row = ws.addRow([
      r.contractCode,
      r.titular,
      r.monthlyAmount,
      r.totalAmount,
      r.paidAmountUsd,
      r.paidAmountBs,
      r.invoiceStatus,
      r.isPaid ? 'Sí' : 'No',
      r.paymentDate || '',
      r.advisorName,
    ]);
    row.height = 20;

    for (let c = 1; c <= TOTAL_COLS; c++) {
      applyDataCellStyle(row.getCell(c));
    }

    row.getCell(1).alignment = { horizontal: 'center' };
    row.getCell(2).alignment = { horizontal: 'left' };
    row.getCell(3).alignment = { horizontal: 'right' };
    row.getCell(3).numFmt = USD_FMT;
    row.getCell(4).alignment = { horizontal: 'right' };
    row.getCell(4).numFmt = USD_FMT;
    row.getCell(5).alignment = { horizontal: 'right' };
    row.getCell(5).numFmt = USD_FMT;
    row.getCell(6).alignment = { horizontal: 'right' };
    row.getCell(6).numFmt = BS_FMT;
    row.getCell(7).alignment = { horizontal: 'center' };
    row.getCell(8).alignment = { horizontal: 'center' };
    row.getCell(9).alignment = { horizontal: 'center' };

    sums.monthlyAmountSum += r.monthlyAmount;
    sums.totalFacturaSum += r.totalAmount;
    sums.paidAmountUsdSum += r.paidAmountUsd;
    sums.paidAmountBsSum += r.paidAmountBs;
  }

  return sums;
}

function renderGrandTotal(ws: ExcelJS.Worksheet, sums: ContractReportSums): void {
  const grandTotalRow = ws.addRow([
    'TOTAL GENERAL',
    '',
    sums.monthlyAmountSum,
    sums.totalFacturaSum,
    sums.paidAmountUsdSum,
    sums.paidAmountBsSum,
    '',
    '',
    '',
    '',
  ]);
  ws.mergeCells(grandTotalRow.number, 1, grandTotalRow.number, 2);
  grandTotalRow.height = 24;

  for (let c = 1; c <= TOTAL_COLS; c++) {
    applyGrandTotalStyle(grandTotalRow.getCell(c), c === 1 ? 'left' : 'right');
  }

  grandTotalRow.getCell(3).numFmt = USD_FMT;
  grandTotalRow.getCell(4).numFmt = USD_FMT;
  grandTotalRow.getCell(5).numFmt = USD_FMT;
  grandTotalRow.getCell(6).numFmt = BS_FMT;
}

/** Renderiza el libro Excel de Detalle de Contratos con formato Bs. y 10 columnas alineadas. */
export async function renderContractReportExcel(
  rows: readonly ContractReportRow[],
  monthLabel: string,
  year: number,
): Promise<Buffer> {
  const { workbook, ws } = createWorkbook('Contratos');

  renderTitleAndSubheaders(ws, monthLabel, year);
  renderTableHeaders(ws);
  const sums = renderDataRows(ws, rows);
  renderGrandTotal(ws, sums);

  COL_WIDTHS.forEach((width, index) => {
    ws.getColumn(index + 1).width = width;
  });

  return finishWorkbook(workbook);
}
