import ExcelJS from 'exceljs';
import { EventualityType } from '../../eventualities/enums/eventuality.enum';
import {
  GeneralStatementResult,
  GeneralStatementRow,
} from '../interfaces/eventuality-statement.interface';
import {
  applyDataCellStyle,
  applyGrandTotalStyle,
  applyTableHeaderStyle,
  applyTitleRowStyle,
  BRAND_COLORS,
  createWorkbook,
  finishWorkbook,
} from '../report-utils';
import {
  buildDetailedStatementExcel,
  DetailedExcelInput,
} from './eventuality-statement-detailed-excel.helper';
import { populateGeneralTypeSummarySheet } from './eventuality-statement-type-excel.helper';

export { buildDetailedStatementExcel };
export type { DetailedExcelInput };

export interface GeneralExcelInput {
  readonly filtersSummary: string;
  readonly generatedAt: string;
  readonly statement: GeneralStatementResult;
}

const USD_FMT = '$#,##0.00';
const PCT_FMT = '0.00"%"';
const GENERAL_COLS = 25;

function writeHeaderBanner(
  ws: ExcelJS.Worksheet,
  title: string,
  filtersSummary: string,
  generatedAt: string,
): void {
  const titleRow = ws.addRow([title]);
  ws.mergeCells(1, 1, 1, GENERAL_COLS);
  applyTitleRowStyle(titleRow.getCell(1));
  titleRow.height = 34;

  const infoRow = ws.addRow([`Filtros: ${filtersSummary}  |  Generado: ${generatedAt}`]);
  ws.mergeCells(2, 1, 2, GENERAL_COLS);
  infoRow.getCell(1).font = {
    name: 'Calibri',
    size: 10,
    italic: true,
    color: { argb: `FF${BRAND_COLORS.mediumText}` },
  };
  infoRow.height = 20;
}

function writeSummaryBanner(ws: ExcelJS.Worksheet, statement: GeneralStatementResult): void {
  const t = statement.totals;
  const kpiRow = ws.addRow([
    `Períodos: ${t.periodCount}`,
    `Inicial: $${t.initialCoverageTotal.toFixed(2)}`,
    `Reservado: $${t.reservedCoverageTotal.toFixed(2)}`,
    `Consumido: $${t.consumedCoverageTotal.toFixed(2)}`,
    `Disponible: $${t.remainingCoverageTotal.toFixed(2)}`,
    `Excedente Paciente: $${t.patientExcessTotal.toFixed(2)}`,
  ]);
  kpiRow.height = 22;
  for (let c = 1; c <= 6; c++) {
    const cell = kpiRow.getCell(c);
    cell.font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: `FF${BRAND_COLORS.primaryGreen}` },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `FF${BRAND_COLORS.subtotalGreen}` },
    };
  }
  ws.addRow([]);
}

function toGeneralRowValues(r: GeneralStatementRow): (string | number)[] {
  return [
    r.contractCode,
    r.portfolioName,
    r.identityCard,
    r.personName,
    r.roleLabel,
    r.planName,
    r.periodLabel,
    r.statusLabel,
    r.initialCoverage,
    r.reservedCoverage,
    r.consumedCoverage,
    r.remainingCoverage,
    r.usagePercentage,
    r.eventualityCount,
    r.byType[EventualityType.APS].count,
    r.byType[EventualityType.APS].coveredAmount,
    r.byType[EventualityType.CONSULTATION].count,
    r.byType[EventualityType.CONSULTATION].coveredAmount,
    r.byType[EventualityType.STUDY].count,
    r.byType[EventualityType.STUDY].coveredAmount,
    r.byType[EventualityType.EMERGENCY].count,
    r.byType[EventualityType.EMERGENCY].coveredAmount,
    r.byType[EventualityType.HOSPITALIZATION].count,
    r.byType[EventualityType.HOSPITALIZATION].coveredAmount,
    r.patientExcessTotal,
  ];
}

function formatMoneyAndPercentCols(row: ExcelJS.Row): void {
  for (const col of [9, 10, 11, 12, 16, 18, 20, 22, 24, 25]) {
    row.getCell(col).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(col).numFmt = USD_FMT;
  }
  row.getCell(13).alignment = { horizontal: 'right', vertical: 'middle' };
  row.getCell(13).numFmt = PCT_FMT;
}

function populateGeneralSheet(ws: ExcelJS.Worksheet, input: GeneralExcelInput): void {
  writeHeaderBanner(
    ws,
    'SIRCA - ESTADO DE CUENTA DE EVENTUALIDADES (GENERAL)',
    input.filtersSummary,
    input.generatedAt,
  );
  writeSummaryBanner(ws, input.statement);

  const headers = [
    'CONTRATO',
    'CARTERA',
    'CÉDULA AFILIADO',
    'NOMBRE AFILIADO',
    'ROL',
    'PLAN',
    'PERÍODO',
    'ESTADO PERÍODO',
    'COBERTURA INICIAL ($)',
    'RESERVADO ($)',
    'CONSUMIDO ($)',
    'DISPONIBLE ($)',
    '% USO',
    'CANT. EVENTUALIDADES',
    'APS (#)',
    'APS ($)',
    'CONSULTA (#)',
    'CONSULTA ($)',
    'ESTUDIO (#)',
    'ESTUDIO ($)',
    'EMERGENCIA (#)',
    'EMERGENCIA ($)',
    'HOSP. (#)',
    'HOSP. ($)',
    'EXCEDENTE PACIENTE ($)',
  ];
  const headerRow = ws.addRow(headers);
  headerRow.height = 24;
  for (let c = 1; c <= GENERAL_COLS; c++) applyTableHeaderStyle(headerRow.getCell(c));

  for (const r of input.statement.rows) {
    const row = ws.addRow(toGeneralRowValues(r));
    row.height = 20;
    for (let c = 1; c <= GENERAL_COLS; c++) applyDataCellStyle(row.getCell(c));
    formatMoneyAndPercentCols(row);
  }

  const t = input.statement.totals;
  const bt = t.byTypeTotals;
  const totalRow = ws.addRow([
    'TOTAL GENERAL',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    t.initialCoverageTotal,
    t.reservedCoverageTotal,
    t.consumedCoverageTotal,
    t.remainingCoverageTotal,
    '',
    t.eventualityCountTotal,
    bt[EventualityType.APS].count,
    bt[EventualityType.APS].coveredAmount,
    bt[EventualityType.CONSULTATION].count,
    bt[EventualityType.CONSULTATION].coveredAmount,
    bt[EventualityType.STUDY].count,
    bt[EventualityType.STUDY].coveredAmount,
    bt[EventualityType.EMERGENCY].count,
    bt[EventualityType.EMERGENCY].coveredAmount,
    bt[EventualityType.HOSPITALIZATION].count,
    bt[EventualityType.HOSPITALIZATION].coveredAmount,
    t.patientExcessTotal,
  ]);
  ws.mergeCells(totalRow.number, 1, totalRow.number, 2);
  totalRow.height = 24;
  for (let c = 1; c <= GENERAL_COLS; c++) {
    applyGrandTotalStyle(totalRow.getCell(c), c === 1 ? 'left' : 'right');
  }
  formatMoneyAndPercentCols(totalRow);

  for (let c = 1; c <= GENERAL_COLS; c++) {
    ws.getColumn(c).width = c === 4 || c === 7 ? 28 : c <= 8 ? 18 : 15;
  }
}

/** Construye el Excel de Estado de Cuenta General (2 hojas). */
export async function buildGeneralStatementExcel(input: GeneralExcelInput): Promise<Buffer> {
  const { workbook, ws } = createWorkbook('Estado de Cuenta General');
  populateGeneralSheet(ws, input);

  const summarySheet = workbook.addWorksheet('Resumen por Tipo', {
    properties: { defaultColWidth: 18 },
    pageSetup: { orientation: 'landscape', fitToPage: true },
  });
  populateGeneralTypeSummarySheet(
    summarySheet,
    input.filtersSummary,
    input.generatedAt,
    input.statement,
  );

  return finishWorkbook(workbook);
}
