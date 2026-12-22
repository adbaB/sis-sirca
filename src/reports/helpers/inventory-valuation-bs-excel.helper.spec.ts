import ExcelJS from 'exceljs';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import type { InventoryValuationBsReportData } from '../interfaces/inventory-valuation-bs-report.interface';
import { buildInventoryValuationBsExcel } from './inventory-valuation-bs-excel.helper';
import {
  formatArt177PeriodLabels,
  resolveFiscalCompanyHeader,
} from './inventory-valuation-bs-fiscal.helper';

describe('inventory-valuation-bs-excel.helper (Art. 177 ISLR)', () => {
  const baseData: InventoryValuationBsReportData = {
    startDateFormatted: '01/01/2026',
    endDateFormatted: '31/01/2026',
    filtersSummary: 'Período: 01/01/2026 al 31/01/2026 · Almacén: Almacén Principal',
    generatedAt: '31/01/2026, 5:00:00 p. m.',
    fiscalHeader: resolveFiscalCompanyHeader(),
    ...formatArt177PeriodLabels('2026-01-01', '2026-01-31'),
    warehouseLabel: 'Almacén Principal',
    warehouseCode: 'ALM-PRINCIPAL',
    rows: [
      {
        variantId: 'var-1',
        code: '080106',
        sku: 'CAP-50',
        alternativeCode: '080106',
        batchNumber: 'LOT-01',
        productName: 'Captopril 50mg',
        description: 'Captopril 50mg (Tableta x 30)',
        productType: InventoryProductType.MEDICAMENTO,
        categoryName: 'Cardiología',
        presentationLabel: 'Tableta x 30',
        unitOfMeasure: 'CAJA',
        layerUnitCostBs: 10,
        unitCostUsd: 0.2,
        unitCostBs: 10,
        openingStock: 10,
        openingUnitCostBs: 10,
        openingValueUsd: 2,
        openingValueBs: 100,
        entriesQty: 0,
        entriesUnitCostBs: 0,
        entriesValueUsd: 0,
        entriesValueBs: 0,
        exitsQty: 4,
        exitsUnitCostBs: 10,
        exitsValueUsd: 0.8,
        exitsValueBs: 40,
        selfConsumptionQty: 0,
        selfConsumptionValueBs: 0,
        closingStock: 6,
        closingValueUsd: 1.2,
        closingValueBs: 60,
        isNewEntryInPeriod: false,
      },
      {
        variantId: 'var-2',
        code: '057174',
        sku: 'DEX-10',
        alternativeCode: '057174',
        batchNumber: 'LOT-02',
        productName: 'Solución Dextrosa 10%',
        description: 'Solución Dextrosa 10% (500 ml)',
        productType: InventoryProductType.MEDICAMENTO,
        categoryName: 'Soluciones',
        presentationLabel: '500 ml',
        unitOfMeasure: 'FRASCO',
        layerUnitCostBs: 150,
        unitCostUsd: 3,
        unitCostBs: 150,
        openingStock: 0,
        openingUnitCostBs: 0,
        openingValueUsd: 0,
        openingValueBs: 0,
        entriesQty: 5,
        entriesUnitCostBs: 150,
        entriesValueUsd: 15,
        entriesValueBs: 750,
        exitsQty: 1,
        exitsUnitCostBs: 150,
        exitsValueUsd: 3,
        exitsValueBs: 150,
        selfConsumptionQty: 0,
        selfConsumptionValueBs: 0,
        closingStock: 4,
        closingValueUsd: 12,
        closingValueBs: 600,
        isNewEntryInPeriod: true,
      },
    ],
    movementDetails: [],
    summary: {
      totalLayers: 2,
      totalVariants: 2,
      totalOpeningStock: 10,
      totalOpeningValueBs: 100,
      totalOpeningValueUsd: 2,
      totalEntriesQty: 5,
      totalEntriesValueBs: 750,
      totalEntriesValueUsd: 15,
      totalExitsQty: 5,
      totalExitsValueBs: 190,
      totalExitsValueUsd: 3.8,
      totalSelfConsumptionQty: 0,
      totalSelfConsumptionValueBs: 0,
      totalClosingStock: 10,
      totalClosingValueBs: 660,
      totalClosingValueUsd: 13.2,
    },
  };

  it('generates Art. 177 ISLR Excel sheet with fiscal headers, 15 columns, live formulas, and SUM totals', async () => {
    const buffer = await buildInventoryValuationBsExcel(baseData);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(wb.worksheets.map((s) => s.name)).toEqual(['ENERO 2026', 'Detalle Movimientos (Bs)']);

    const ws = wb.worksheets[0];
    expect(String(ws.getCell('A1').value)).toContain('SALUD INTEGRAL EL ROSARIO, C.A.');
    expect(ws.getCell('I1').value).toBe('Mes: ENERO 2026');
    expect(String(ws.getCell('A2').value)).toContain('J - 50177638-5');
    expect(ws.getCell('I2').value).toBe('Almacén: Almacén Principal');
    expect(String(ws.getCell('A4').value)).toContain('ARTÍCULO 177');

    expect(ws.getCell('C6').value).toBe('Existencia Inicial');
    expect(ws.getCell('F6').value).toBe('ENTRADAS');
    expect(ws.getCell('I6').value).toBe('SALIDAS');
    expect(ws.getCell('L6').value).toBe('AUTOCONSUMO');
    expect(ws.getCell('N6').value).toBe('Existencia Final');

    expect(ws.getCell('A7').value).toBe('CODIGO');
    expect(ws.getCell('O7').value).toBe('Monto Bs.');

    // Row 8: carried-over row formulas (ExcelJS omits cached result:0 on xlsx reload)
    expect(ws.getCell('A8').value).toBe('080106');
    expect(ws.getCell('E8').value).toMatchObject({ formula: 'C8*D8', result: 100 });
    expect(ws.getCell('H8').value).toMatchObject({ formula: 'F8*G8' });
    expect(ws.getCell('J8').value).toMatchObject({ formula: 'D8', result: 10 });
    expect(ws.getCell('K8').value).toMatchObject({ formula: 'I8*J8', result: 40 });
    expect(ws.getCell('M8').value).toMatchObject({ formula: 'L8*D8' });
    expect(ws.getCell('N8').value).toMatchObject({ formula: 'C8+F8-I8-L8', result: 6 });
    expect(ws.getCell('O8').value).toMatchObject({ formula: 'N8*D8', result: 60 });

    // Row 9: new-entry row references G9 for exit/closing cost
    expect(ws.getCell('J9').value).toMatchObject({ formula: 'G9', result: 150 });
    expect(ws.getCell('M9').value).toMatchObject({ formula: 'L9*G9' });
    expect(ws.getCell('O9').value).toMatchObject({ formula: 'N9*G9', result: 600 });

    // Row 10: Totals with SUM formulas
    expect(ws.getCell('A10').value).toBe('TOTALES');
    expect(ws.getCell('C10').value).toMatchObject({ formula: 'SUM(C8:C9)', result: 10 });
    expect(ws.getCell('E10').value).toMatchObject({ formula: 'SUM(E8:E9)', result: 100 });
    expect(ws.getCell('H10').value).toMatchObject({ formula: 'SUM(H8:H9)', result: 750 });
    expect(ws.getCell('K10').value).toMatchObject({ formula: 'SUM(K8:K9)', result: 190 });
    expect(ws.getCell('N10').value).toMatchObject({ formula: 'SUM(N8:N9)', result: 10 });
    expect(ws.getCell('O10').value).toMatchObject({ formula: 'SUM(O8:O9)', result: 660 });
  });

  it('uses numeric zeros without invalid SUM formulas when no rows exist and labels partial ranges cleanly', async () => {
    const emptyData: InventoryValuationBsReportData = {
      ...baseData,
      ...formatArt177PeriodLabels('2026-01-05', '2026-01-20'),
      rows: [],
      summary: {
        totalLayers: 0,
        totalVariants: 0,
        totalOpeningStock: 0,
        totalOpeningValueBs: 0,
        totalOpeningValueUsd: 0,
        totalEntriesQty: 0,
        totalEntriesValueBs: 0,
        totalEntriesValueUsd: 0,
        totalExitsQty: 0,
        totalExitsValueBs: 0,
        totalExitsValueUsd: 0,
        totalSelfConsumptionQty: 0,
        totalSelfConsumptionValueBs: 0,
        totalClosingStock: 0,
        totalClosingValueBs: 0,
        totalClosingValueUsd: 0,
      },
    };

    const buffer = await buildInventoryValuationBsExcel(emptyData);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    const ws = wb.worksheets[0];
    expect(ws.name).toBe('Art. 177 ISLR');
    expect(ws.getCell('I1').value).toBe('Período: 05/01/2026 al 20/01/2026');
    expect(ws.getCell('C8').value).toBe(0);
    expect(ws.getCell('O8').value).toBe(0);
  });
});
