import ExcelJS from 'exceljs';
import {
  DetailedPeriodBlock,
  DetailedStatementResult,
} from '../interfaces/eventuality-statement.interface';
import {
  applyDataCellStyle,
  applyGrandTotalStyle,
  applySectionHeaderStyle,
  applySubtotalCellStyle,
  applyTableHeaderStyle,
  applyTitleRowStyle,
  BRAND_COLORS,
  createWorkbook,
  finishWorkbook,
} from '../report-utils';

export interface DetailedExcelInput {
  readonly filtersSummary: string;
  readonly generatedAt: string;
  readonly statement: DetailedStatementResult;
}

const COLS = 10;
const USD_FMT = '$#,##0.00';
const WIDTHS = [20, 18, 20, 34, 22, 16, 20, 16, 18, 22];

function formatMoneyCols(row: ExcelJS.Row, cols: readonly number[]): void {
  for (const c of cols) {
    row.getCell(c).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(c).numFmt = USD_FMT;
  }
}

function renderPeriodBlock(ws: ExcelJS.Worksheet, block: DetailedPeriodBlock): void {
  const barText =
    `${block.contractCode} | ${block.personName} (${block.identityCard}) | ${block.planName} | ` +
    `${block.periodLabel} | INICIAL: $${block.initialCoverage.toFixed(2)} | ` +
    `RESERVADO: $${block.reservedCoverage.toFixed(2)} | CONSUMIDO: $${block.consumedCoverage.toFixed(2)} | ` +
    `DISPONIBLE: $${block.remainingCoverage.toFixed(2)}`;
  const barRow = ws.addRow([barText]);
  ws.mergeCells(barRow.number, 1, barRow.number, COLS);
  applySectionHeaderStyle(barRow.getCell(1));
  barRow.height = 24;

  const headerRow = ws.addRow([
    'NIVEL / SINIESTRO',
    'FECHA',
    'TIPO / CATEGORÍA',
    'CLÍNICA / MÉDICO / DESCRIPCIÓN',
    'ESTADO / LÍMITE',
    'COSTO TOTAL ($)',
    'COBERTURA / DEDUCCIÓN ($)',
    'RESERVADO ($)',
    'EXCEDENTE PACIENTE ($)',
    'SALDO RESTANTE COBERTURA ($)',
  ]);
  headerRow.height = 22;
  for (let c = 1; c <= COLS; c++) applyTableHeaderStyle(headerRow.getCell(c));

  if (block.eventualities.length === 0) {
    const emptyRow = ws.addRow(['Sin eventualidades registradas en el rango seleccionado.']);
    ws.mergeCells(emptyRow.number, 1, emptyRow.number, COLS);
    applyDataCellStyle(emptyRow.getCell(1));
  }

  for (const evt of block.eventualities) {
    const evtRow = ws.addRow([
      evt.claimNumber,
      evt.dateFormatted,
      evt.typeLabel,
      evt.providerLabel,
      evt.statusLabel,
      evt.totalCost,
      evt.totalCoverageDeducted,
      evt.reservedCoverageAmount,
      evt.patientExcessAmount,
      evt.closingRemainingBalance,
    ]);
    evtRow.height = 20;
    for (let c = 1; c <= COLS; c++) {
      applyDataCellStyle(evtRow.getCell(c));
      evtRow.getCell(c).font = { name: 'Calibri', size: 10, bold: true };
    }
    formatMoneyCols(evtRow, [6, 7, 8, 9, 10]);

    for (const mov of evt.movements) {
      const movRow = ws.addRow([
        '  ↳ Movimiento',
        mov.dateFormatted,
        mov.categoryLabel,
        mov.description,
        `Consume límite: ${mov.consumesLimit ? 'Sí' : 'No'}`,
        mov.costAmount,
        mov.coverageDeductedAmount,
        '-',
        '-',
        mov.runningRemainingBalance,
      ]);
      movRow.height = 18;
      for (let c = 1; c <= COLS; c++) applyDataCellStyle(movRow.getCell(c));
      formatMoneyCols(movRow, [6, 7, 10]);
      movRow.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' };
      movRow.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
    }
  }

  const reconText =
    `Conciliación Período — Cobertura Inicial: $${block.initialCoverage.toFixed(2)} | ` +
    `Saldo Apertura: $${block.openingBalance.toFixed(2)} | ` +
    `Deducido en Movimientos: $${block.totalDeductedInMovements.toFixed(2)} | ` +
    `Reserva Activa: $${block.reservedCoverage.toFixed(2)} | ` +
    `Disponible Actual: $${block.remainingCoverage.toFixed(2)}`;
  const reconRow = ws.addRow([reconText]);
  ws.mergeCells(reconRow.number, 1, reconRow.number, COLS);
  applySubtotalCellStyle(reconRow.getCell(1));
  reconRow.getCell(1).font = {
    name: 'Calibri',
    size: 10,
    bold: true,
    color: { argb: `FF${BRAND_COLORS.darkText}` },
  };
  reconRow.height = 22;
  ws.addRow([]);
}

/** Construye el Excel de Estado de Cuenta Detallado (1 hoja jerárquica). */
export async function buildDetailedStatementExcel(input: DetailedExcelInput): Promise<Buffer> {
  const { workbook, ws } = createWorkbook('Estado de Cuenta Detallado');

  const titleRow = ws.addRow(['SIRCA - ESTADO DE CUENTA DE EVENTUALIDADES (DETALLADO)']);
  ws.mergeCells(1, 1, 1, COLS);
  applyTitleRowStyle(titleRow.getCell(1));
  titleRow.height = 34;

  const infoRow = ws.addRow([
    `Filtros: ${input.filtersSummary}  |  Generado: ${input.generatedAt}`,
  ]);
  ws.mergeCells(2, 1, 2, COLS);
  infoRow.getCell(1).font = {
    name: 'Calibri',
    size: 10,
    italic: true,
    color: { argb: `FF${BRAND_COLORS.mediumText}` },
  };
  infoRow.height = 20;
  ws.addRow([]);

  for (const block of input.statement.blocks) {
    renderPeriodBlock(ws, block);
  }

  const gt = input.statement.grandTotals;
  const grandRow = ws.addRow([
    `TOTAL GENERAL (${gt.totalEventualities} eventualidades)`,
    '',
    '',
    '',
    '',
    gt.totalCost,
    gt.totalCovered,
    gt.totalReserved,
    gt.totalPatientExcess,
    '',
  ]);
  ws.mergeCells(grandRow.number, 1, grandRow.number, 5);
  grandRow.height = 24;
  for (let c = 1; c <= COLS; c++)
    applyGrandTotalStyle(grandRow.getCell(c), c === 1 ? 'left' : 'right');
  formatMoneyCols(grandRow, [6, 7, 8, 9]);

  WIDTHS.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  return finishWorkbook(workbook);
}
