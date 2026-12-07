import ExcelJS from 'exceljs';
import { GeneralStatementResult } from '../interfaces/eventuality-statement.interface';
import {
  applyDataCellStyle,
  applyGrandTotalStyle,
  applyTableHeaderStyle,
  applyTitleRowStyle,
  BRAND_COLORS,
} from '../report-utils';

const USD_FMT = '$#,##0.00';
const PCT_FMT = '0.00"%"';

export function populateGeneralTypeSummarySheet(
  ws: ExcelJS.Worksheet,
  filtersSummary: string,
  generatedAt: string,
  statement: GeneralStatementResult,
): void {
  const cols = 6;
  const titleRow = ws.addRow(['RESUMEN CONSOLIDADO POR TIPO DE EVENTUALIDAD']);
  ws.mergeCells(1, 1, 1, cols);
  applyTitleRowStyle(titleRow.getCell(1));
  titleRow.height = 34;

  const infoRow = ws.addRow([`Filtros: ${filtersSummary}  |  Generado: ${generatedAt}`]);
  ws.mergeCells(2, 1, 2, cols);
  infoRow.getCell(1).font = {
    name: 'Calibri',
    size: 10,
    italic: true,
    color: { argb: `FF${BRAND_COLORS.mediumText}` },
  };
  infoRow.height = 20;
  ws.addRow([]);

  const headerRow = ws.addRow([
    'TIPO DE EVENTUALIDAD',
    'CANTIDAD',
    'COSTO TOTAL ($)',
    'COBERTURA SIRCA ($)',
    'EXCEDENTE PACIENTE ($)',
    '% SOBRE CONSUMIDO',
  ]);
  headerRow.height = 24;
  for (let c = 1; c <= cols; c++) applyTableHeaderStyle(headerRow.getCell(c));

  let totalCount = 0;
  let totalCost = 0;
  let totalCovered = 0;
  let totalExcess = 0;

  for (const item of statement.typeSummary) {
    const row = ws.addRow([
      item.label,
      item.count,
      item.totalCost,
      item.totalCovered,
      item.totalPatientExcess,
      item.percentageOfConsumed,
    ]);
    row.height = 20;
    for (let c = 1; c <= cols; c++) applyDataCellStyle(row.getCell(c));
    row.getCell(3).numFmt = USD_FMT;
    row.getCell(4).numFmt = USD_FMT;
    row.getCell(5).numFmt = USD_FMT;
    row.getCell(6).numFmt = PCT_FMT;
    totalCount += item.count;
    totalCost += item.totalCost;
    totalCovered += item.totalCovered;
    totalExcess += item.totalPatientExcess;
  }

  const grandRow = ws.addRow([
    'TOTAL GENERAL',
    totalCount,
    totalCost,
    totalCovered,
    totalExcess,
    totalCovered > 0 ? 100 : 0,
  ]);
  grandRow.height = 24;
  for (let c = 1; c <= cols; c++)
    applyGrandTotalStyle(grandRow.getCell(c), c === 1 ? 'left' : 'right');
  grandRow.getCell(3).numFmt = USD_FMT;
  grandRow.getCell(4).numFmt = USD_FMT;
  grandRow.getCell(5).numFmt = USD_FMT;
  grandRow.getCell(6).numFmt = PCT_FMT;

  [24, 14, 18, 22, 22, 20].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}
