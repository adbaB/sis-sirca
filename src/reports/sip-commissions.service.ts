import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DateTime } from 'luxon';
import { DataSource } from 'typeorm';
import {
  CARACAS_ZONE,
  formatToISODateString,
  getBillingDateWindows,
  getCaracasDateTime,
  getCaracasTodayJSDate,
} from '../common/utils/date.util';
import { ExchangeRateService } from '../exchange-rate/services/exchange-rate.service';
import { PdfService } from '../pdf/services/pdf.service';
import {
  applyGrandTotalStyle,
  BRAND_COLORS,
  createWorkbook,
  fetchAdvisorName,
  finishWorkbook,
  formatDateES,
  getGeneratedAtTimestamp,
  loadLogoBase64,
  loadLogoImagePath,
  thinBorder,
} from './report-utils';

/** One row in the commission report grid */
export interface CommissionRow {
  planName: string;
  planAmount: number;
  commissionAmount: number;
  affiliatesByPortfolio: Record<string, number>; // portfolio_code → count
  totalAffiliates: number;
  totalCommission: number;
}

/** One detailed affiliate row for the second sheet / PDF detail */
export interface SipAffiliateDetailRow {
  lineId: string;
  contractCode: string;
  legacyCode: string | null;
  affiliateCard: string;
  affiliateName: string;
  advisorCode: string;
  advisorName: string;
  fullAdvisorName: string;
  advisorCommissionPercentage: number;
  advisorCommissionAmount: number;
  portfolioCode: string;
  planName: string;
  planAmount: number;
  commissionAmount: number;
  affiliationDate: string;
  operationDate: string;
  billingMonth: string;
}

/** A full section of the report */
export interface ReportSection {
  title: string;
  rows: CommissionRow[];
  subtotalAffiliatesByPortfolio: Record<string, number>;
  subtotalAffiliates: number;
  subtotalCommission: number;
  affiliateDetails: SipAffiliateDetailRow[];
}

/** Complete report data */
export interface SipCommissionReport {
  startDate: string;
  endDate: string;
  advisorName?: string;
  sections: ReportSection[];
  grandTotalCommission: number;
  portfolioCodes: string[];
  exchangeRate?: number;
  exchangeRateDate?: string;
  grandTotalCommissionBs?: number;
}

export interface SipCommissionQueryRow {
  line_id?: string;
  line_category?: string;
  plan_name: string;
  plan_amount: string | number;
  commission_amount: string | number;
  portfolio_code: string;
  contract_code: string;
  legacy_code: string | null;
  billing_month: string;
  affiliation_date: string | Date;
  payment_date: string | Date;
  operation_date: string | Date;
  due_date: string | Date;
  issue_date: string | Date;
  affiliate_count?: string | number;
  advisor_name?: string;
  advisor_code?: string | number;
  advisor_commission_percentage?: string | number;
  affiliate_id_type?: string;
  affiliate_id_number?: string;
  affiliate_name?: string;
}

// Use BRAND_COLORS from shared report-utils
const BRAND = {
  ...BRAND_COLORS,
  border: BRAND_COLORS.borderColor,
  altBackground: BRAND_COLORS.lightGrayBg,
};

@Injectable()
export class SipCommissionsService {
  private readonly logger = new Logger(SipCommissionsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly pdfService: PdfService,
    private readonly exchangeRateService: ExchangeRateService,
  ) {}

  /**
   * Build the complete SIP commission report data from the database.
   */
  async buildReportData(
    year: number,
    month: number,
    advisorId?: string,
    rateDate?: string,
  ): Promise<SipCommissionReport> {
    const windows = getBillingDateWindows(year, month);
    const startDate = windows.queryStart;
    const endDate = windows.queryEnd;

    let advisorName: string;
    try {
      advisorName = await fetchAdvisorName(this.dataSource, advisorId);
    } catch (err) {
      this.logger.error('Error fetching advisor name:', err);
      throw new InternalServerErrorException('Error al obtener el nombre del asesor.');
    }

    // 1. Get all active portfolio codes for column headers
    let portfolios: Array<{ code: string }>;
    try {
      portfolios = await this.dataSource.query(
        "SELECT code FROM portfolios WHERE status = 'ACTIVE' AND deleted_at IS NULL ORDER BY code",
      );
    } catch (err) {
      this.logger.error('Error querying portfolios:', err);
      throw new InternalServerErrorException(
        'Error al obtener las carteras para el reporte de comisiones.',
      );
    }
    const activePortfolioCodes: string[] = portfolios.map((p) => p.code);

    // 2. Determine which contract codes are "convenio inicial" (SIR-002-001 to SIR-002-060)
    const convenioInicialPattern = '^SIR-002-0[0-5][0-9]$|^SIR-002-060$';

    // 3. Fetch all invoice lines (MENSUALIDAD only) with payments in the operation_date window
    let rawData: SipCommissionQueryRow[];
    try {
      let query = `
        SELECT
          il.id        AS line_id,
          il.category  AS line_category,
          p.name       AS plan_name,
          COALESCE(il.amount, p.amount) AS plan_amount,
          p.commission_amount,
          COALESCE(pf.code, 'SIN_CARTERA') AS portfolio_code,
          c.code       AS contract_code,
          c.legacy_code,
          inv.billing_month,
          COALESCE(c.affiliation_date, c.created_at) AS affiliation_date,
          pay.payment_date,
          COALESCE(pay.operation_date, pay.payment_date) AS operation_date,
          inv.due_date,
          inv.issue_date,
          1            AS affiliate_count,
          COALESCE(adv.name, 'Sin asesor') AS advisor_name,
          adv.code     AS advisor_code,
          COALESCE(adv.commission, 0)      AS advisor_commission_percentage,
          COALESCE(pers.type_identity_card, titular_pers.type_identity_card) AS affiliate_id_type,
          COALESCE(pers.identity_card, titular_pers.identity_card)           AS affiliate_id_number,
          COALESCE(pers.name, titular_pers.name, 'Sin afiliado')              AS affiliate_name
        FROM invoice_lines il
        JOIN invoices inv        ON il.invoice_id = inv.id AND inv.deleted_at IS NULL
        JOIN contracts c         ON inv.contract_id = c.id AND c.deleted_at IS NULL
        JOIN plans p             ON il.plan_id = p.id AND p.deleted_at IS NULL
        LEFT JOIN portfolios pf  ON c.portfolio_id = pf.id AND pf.deleted_at IS NULL
        LEFT JOIN advisors adv   ON c.advisor_id = adv.id AND adv.deleted_at IS NULL
        LEFT JOIN persons pers   ON il.person_id = pers.id AND pers.deleted_at IS NULL
        LEFT JOIN contract_persons cp ON cp.contract_id = c.id AND cp.is_billing_owner = true AND cp.deleted_at IS NULL
        LEFT JOIN persons titular_pers ON cp.person_id = titular_pers.id AND titular_pers.deleted_at IS NULL
        JOIN (
          SELECT invoice_id,
                 MAX(payment_date) AS payment_date,
                 MAX(operation_date) AS operation_date
          FROM payments
          WHERE status = 'COMPLETED' AND deleted_at IS NULL
          GROUP BY invoice_id
        ) pay ON pay.invoice_id = inv.id
        WHERE c.status IN ('ACTIVE', 'SUSPENDED')
          AND c.is_internal_staff = false
          AND il.category IN ('MENSUALIDAD', 'INCLUSION')
          AND il.deleted_at IS NULL
          AND COALESCE(pay.operation_date, pay.payment_date)::date >= $1::date
          AND COALESCE(pay.operation_date, pay.payment_date)::date <= $2::date
      `;

      const params: string[] = [windows.queryStart, windows.queryEnd];
      if (advisorId) {
        query += ` AND c.advisor_id = $3`;
        params.push(advisorId);
      }

      rawData = await this.dataSource.query(query, params);
    } catch (err) {
      this.logger.error('Error querying invoice lines for SIP commissions:', err);
      throw new InternalServerErrorException(
        'Error al obtener los datos de facturación para el reporte de comisiones.',
      );
    }

    // Collect all unique portfolio codes from rawData
    const foundCodes = new Set<string>();
    for (const row of rawData) {
      foundCodes.add(row.portfolio_code);
    }
    const extraCodes = Array.from(foundCodes).filter(
      (code) => !activePortfolioCodes.includes(code),
    );
    extraCodes.sort();
    const portfolioCodes = [...activePortfolioCodes, ...extraCodes];

    // 4. Classify each record into a section
    const convenioRe = new RegExp(convenioInicialPattern);
    const sectionBuckets = this.classifyRowsIntoBuckets(rawData, convenioRe, year, month);

    // 5. Aggregate each bucket into sections
    const sectionDefs: Array<{ key: string; title: string }> = [
      { key: 'nuevosOportunos', title: 'AFILIACIONES NUEVOS CONTRATOS' },
      { key: 'nuevosExtemporaneos', title: 'AFILIACIONES EXTEMPORÁNEAS NUEVOS CONTRATOS' },
      { key: 'cobranzasNuevoConvenio', title: 'COBRANZAS EJECUTADAS (SEGÚN NUEVO CONVENIO)' },
      {
        key: 'cobranzasConvenioInicial',
        title: 'COBRANZAS EJECUTADAS: CONVENIO INICIAL DESDE 002-001 HASTA 002-060',
      },
      {
        key: 'extemporaneosNuevoConvenio',
        title: 'COBRANZAS EJECUTADA CON EXTEMPORANEIDAD (SEGÚN NUEVO CONVENIO)',
      },
      { key: 'extemporaneosConvenioInicial', title: 'COBRANZAS EJECUTADA CON EXTEMPORANEIDAD' },
    ];

    const sections: ReportSection[] = [];
    for (const def of sectionDefs) {
      const bucket = sectionBuckets[def.key];
      const section = this.aggregateSection(def.title, bucket, portfolioCodes);
      sections.push(section);
    }

    const grandTotalCommission = sections.reduce((sum, s) => sum + s.subtotalCommission, 0);

    const defaultRateDateStr =
      formatToISODateString(windows.queryEnd) || formatToISODateString(getCaracasTodayJSDate());
    const effectiveRateDateStr = rateDate || defaultRateDateStr;
    let exchangeRate: number | undefined;
    let exchangeRateDate: string | undefined = effectiveRateDateStr;
    let grandTotalCommissionBs: number | undefined;

    if (this.exchangeRateService) {
      const rateEntity =
        await this.exchangeRateService.getLatestExchangeRateOnOrBefore(effectiveRateDateStr);
      if (rateEntity?.rateUsd) {
        exchangeRate = Number(rateEntity.rateUsd);
        exchangeRateDate = formatToISODateString(rateEntity.date) || effectiveRateDateStr;
        grandTotalCommissionBs = Number((grandTotalCommission * exchangeRate).toFixed(2));
      } else {
        if (rateDate) {
          throw new BadRequestException(
            `No se encontró la tasa de cambio para la fecha ${effectiveRateDateStr}.`,
          );
        }
        this.logger.warn(
          `No se encontró la tasa de cambio para la fecha ${effectiveRateDateStr}. El reporte se generará únicamente en USD.`,
        );
      }
    }

    return {
      startDate,
      endDate,
      advisorName,
      sections,
      grandTotalCommission,
      portfolioCodes,
      exchangeRate,
      exchangeRateDate,
      grandTotalCommissionBs,
    };
  }

  private classifyRowsIntoBuckets(
    rawData: SipCommissionQueryRow[],
    convenioRe: RegExp,
    year: number,
    month: number,
  ): Record<string, SipCommissionQueryRow[]> {
    const buckets: Record<string, SipCommissionQueryRow[]> = {
      nuevosOportunos: [],
      nuevosExtemporaneos: [],
      cobranzasNuevoConvenio: [],
      cobranzasConvenioInicial: [],
      extemporaneosNuevoConvenio: [],
      extemporaneosConvenioInicial: [],
    };

    const billingMonth = `${year}-${String(month).padStart(2, '0')}`;

    // Date windows for month M
    const dtM = DateTime.fromObject({ year, month, day: 1 }, { zone: CARACAS_ZONE });
    const prevMonth = dtM.minus({ months: 1 });

    // 20 of (M - 1) to 5 of M
    const startOportunosStr = prevMonth.set({ day: 20 }).toFormat('yyyy-MM-dd');
    const endOportunosStr = dtM.set({ day: 5 }).toFormat('yyyy-MM-dd');

    // 6 of (M - 1) to 19 of (M - 1)
    const startExtempStr = prevMonth.set({ day: 6 }).toFormat('yyyy-MM-dd');
    const endExtempStr = prevMonth.set({ day: 19 }).toFormat('yyyy-MM-dd');

    for (const row of rawData) {
      const isConvenioInicial = row.legacy_code ? convenioRe.test(row.legacy_code) : false;
      const isNew = row.line_category === 'INCLUSION' || this.checkIsNew(row);

      // Inclusiones y nuevas afiliaciones van a las secciones de nuevos/inclusiones, NUNCA a cobranzas
      if (isNew) {
        const affDateStr = this.formatToDateString(row.affiliation_date);
        if (affDateStr >= startOportunosStr && affDateStr <= endOportunosStr) {
          buckets.nuevosOportunos.push(row);
        } else if (affDateStr >= startExtempStr && affDateStr <= endExtempStr) {
          buckets.nuevosExtemporaneos.push(row);
        } else if (affDateStr < startExtempStr) {
          buckets.nuevosExtemporaneos.push(row);
        } else {
          buckets.nuevosOportunos.push(row);
        }
        continue;
      }

      const isBillingMonthMatch = row.billing_month === billingMonth;

      // Extemporaneidad de cobranza: invoice belongs to a different billing month (billing_month != M)
      if (!isBillingMonthMatch) {
        if (isConvenioInicial) {
          buckets.extemporaneosConvenioInicial.push(row);
        } else {
          buckets.extemporaneosNuevoConvenio.push(row);
        }
        continue;
      }

      // billing_month = M: regular cobranza
      if (isConvenioInicial) {
        buckets.cobranzasConvenioInicial.push(row);
      } else {
        buckets.cobranzasNuevoConvenio.push(row);
      }
    }

    return buckets;
  }

  private checkIsNew(row: SipCommissionQueryRow): boolean {
    const affiliationDateStr = this.formatToDateString(row.affiliation_date);
    const issueDateStr = this.formatToDateString(row.issue_date);
    const nextIssueDateStr = formatToISODateString(
      getCaracasDateTime(row.issue_date).plus({ months: 1 }),
    );

    return affiliationDateStr >= issueDateStr && affiliationDateStr < nextIssueDateStr;
  }

  private formatToDateString(dateVal: Date | string): string {
    return formatToISODateString(dateVal);
  }

  /**
   * Aggregate raw rows into a report section, grouped by (planName + planAmount),
   * and build detailed affiliate list sorted by Advisor.
   */
  private aggregateSection(
    title: string,
    rows: SipCommissionQueryRow[],
    portfolioCodes: string[],
  ): ReportSection {
    // Group by plan_name + plan_amount key for summary table
    const grouped = new Map<
      string,
      {
        planName: string;
        planAmount: number;
        commissionAmount: number;
        affiliatesByPortfolio: Record<string, number>;
      }
    >();

    const affiliateDetails: SipAffiliateDetailRow[] = [];

    for (const row of rows) {
      const key = `${row.plan_name}|${Number(row.plan_amount).toFixed(2)}`;
      let group = grouped.get(key);
      if (!group) {
        group = {
          planName: row.plan_name,
          planAmount: Number(row.plan_amount),
          commissionAmount: Number(row.commission_amount),
          affiliatesByPortfolio: {},
        };
        grouped.set(key, group);
      }
      const code = row.portfolio_code;
      const count = Number(row.affiliate_count || 1);
      group.affiliatesByPortfolio[code] = (group.affiliatesByPortfolio[code] || 0) + count;

      // Build affiliate detail record
      const advCode = row.advisor_code != null ? String(row.advisor_code).padStart(3, '0') : '';
      const advName = row.advisor_name || 'Sin asesor';
      const fullAdvName = advCode ? `${advCode} - ${advName}` : advName;

      const affType = row.affiliate_id_type || '';
      const affNum = row.affiliate_id_number || '';
      const affCard = affType && affNum ? `${affType}-${affNum}` : affNum || 'Sin cédula';

      const planAmount = Number(row.plan_amount);
      const commissionAmount = Number(row.commission_amount);
      const advCommissionPct = Number(row.advisor_commission_percentage || 0);
      const advCommissionAmt = planAmount * (advCommissionPct / 100);

      affiliateDetails.push({
        lineId: row.line_id || '',
        contractCode: row.contract_code,
        legacyCode: row.legacy_code,
        affiliateCard: affCard,
        affiliateName: row.affiliate_name || 'Sin afiliado',
        advisorCode: advCode,
        advisorName: advName,
        fullAdvisorName: fullAdvName,
        advisorCommissionPercentage: advCommissionPct,
        advisorCommissionAmount: advCommissionAmt,
        portfolioCode: row.portfolio_code,
        planName: row.plan_name,
        planAmount,
        commissionAmount,
        affiliationDate: formatDateES(row.affiliation_date),
        operationDate: formatDateES(row.operation_date),
        billingMonth: row.billing_month,
      });
    }

    // Build final summary rows
    const commissionRows: CommissionRow[] = [];
    for (const group of grouped.values()) {
      const totalAffiliates = Object.values(group.affiliatesByPortfolio).reduce((s, v) => s + v, 0);
      commissionRows.push({
        planName: group.planName,
        planAmount: group.planAmount,
        commissionAmount: group.commissionAmount,
        affiliatesByPortfolio: group.affiliatesByPortfolio,
        totalAffiliates,
        totalCommission: group.commissionAmount * totalAffiliates,
      });
    }

    // Sort summary rows by plan name then amount
    commissionRows.sort(
      (a, b) => a.planName.localeCompare(b.planName) || a.planAmount - b.planAmount,
    );

    // Sort affiliate details by Advisor, then Contract Code, then Affiliate Name
    affiliateDetails.sort(
      (a, b) =>
        a.fullAdvisorName.localeCompare(b.fullAdvisorName) ||
        a.contractCode.localeCompare(b.contractCode) ||
        a.affiliateName.localeCompare(b.affiliateName),
    );

    // Subtotals for summary table
    const subtotalAffiliatesByPortfolio: Record<string, number> = {};
    for (const code of portfolioCodes) {
      subtotalAffiliatesByPortfolio[code] = commissionRows.reduce(
        (s, r) => s + (r.affiliatesByPortfolio[code] || 0),
        0,
      );
    }
    const subtotalAffiliates = commissionRows.reduce((s, r) => s + r.totalAffiliates, 0);
    const subtotalCommission = commissionRows.reduce((s, r) => s + r.totalCommission, 0);

    return {
      title,
      rows: commissionRows,
      subtotalAffiliatesByPortfolio,
      subtotalAffiliates,
      subtotalCommission,
      affiliateDetails,
    };
  }

  /**
   * Generate the formatted Excel workbook buffer.
   * Includes Sheet 1: 'CUADRO DE COMISIONES MES' (Resumen)
   * and Sheet 2: 'Detalle de Afiliados' (Desglose por Asesor)
   */
  async generateExcel(
    year: number,
    month: number,
    advisorId?: string,
    rateDate?: string,
  ): Promise<Buffer> {
    const report = await this.buildReportData(year, month, advisorId, rateDate);

    // === SHEET 1: RESUMEN DE COMISIONES ===
    const { workbook, ws } = createWorkbook('CUADRO DE COMISIONES MES');

    const portfolioCodes = report.portfolioCodes;
    const totalCols = 3 + portfolioCodes.length + 2;

    const colWidths = [
      35, // A: Plan
      18, // B: Importe Mensual
      20, // C: Comisión x Afiliado
      ...portfolioCodes.map(() => 12), // Portfolio columns
      16, // Total Afiliac.
      18, // Comisión Total
    ];
    ws.columns = colWidths.map((w) => ({ width: w }));

    const logoPath = await loadLogoImagePath(this.logger);
    this.renderLogo(workbook, ws, logoPath);

    let currentRow = 4;
    currentRow = this.renderExcelHeaders(ws, report, totalCols, currentRow);

    for (const section of report.sections) {
      if (section.rows.length === 0) continue;
      currentRow = this.writeSection(ws, section, portfolioCodes, totalCols, currentRow);
      currentRow += 2;
    }

    currentRow++;
    currentRow = this.renderExcelGrandTotal(ws, totalCols, report, currentRow);

    currentRow += 3;
    const footerRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, totalCols);
    const footerCell = footerRow.getCell(1);
    footerCell.value = 'P/Administración SIRCA';
    footerCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: BRAND.lightText } };
    footerCell.alignment = { horizontal: 'center' };

    // === SHEET 2: DETALLE DE AFILIADOS ===
    const wsDetails = workbook.addWorksheet('Detalle de Afiliados', {
      pageSetup: { paperSize: 9, orientation: 'landscape' },
    });

    const detailsColWidths = [
      30, // A: ASESOR
      18, // B: CÓDIGO CONTRATO
      18, // C: CÓDIGO ANTERIOR
      16, // D: CÉDULA AFILIADO
      30, // E: NOMBRE AFILIADO
      14, // F: CARTERA
      25, // G: PLAN DE SALUD
      16, // H: IMPORTE MENSUAL
      18, // I: COMISIÓN PLAN
      18, // J: COMISIÓN ASESOR ($)
      16, // K: MES FACTURADO
      16, // L: FECHA AFILIACIÓN
      18, // M: FECHA OPERACIÓN
    ];
    wsDetails.columns = detailsColWidths.map((w) => ({ width: w }));

    this.renderLogo(workbook, wsDetails, logoPath);

    let detailRowIdx = 4;

    // Header sheet 2
    const titleRow2 = wsDetails.getRow(detailRowIdx);
    wsDetails.mergeCells(detailRowIdx, 1, detailRowIdx, 13);
    const titleCell2 = titleRow2.getCell(1);
    titleCell2.value = 'DETALLE DE AFILIADOS SIP POR CATEGORÍA Y ASESOR';
    titleCell2.font = {
      name: 'Calibri',
      size: 16,
      bold: true,
      color: { argb: BRAND.primaryGreen },
    };
    titleCell2.alignment = { horizontal: 'center', vertical: 'middle' };
    titleRow2.height = 30;
    detailRowIdx++;

    const companyRow2 = wsDetails.getRow(detailRowIdx);
    wsDetails.mergeCells(detailRowIdx, 1, detailRowIdx, 13);
    const companyCell2 = companyRow2.getCell(1);
    companyCell2.value = 'Salud Integral El Rosario C.A.';
    companyCell2.font = { name: 'Calibri', size: 11, color: { argb: BRAND.mediumText } };
    companyCell2.alignment = { horizontal: 'center', vertical: 'middle' };
    detailRowIdx++;

    const corteRow2 = wsDetails.getRow(detailRowIdx);
    wsDetails.mergeCells(detailRowIdx, 1, detailRowIdx, 13);
    const corteCell2 = corteRow2.getCell(1);
    corteCell2.value = `Corte: Del ${formatDateES(report.startDate)} Al ${formatDateES(report.endDate)}`;
    corteCell2.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BRAND.darkText } };
    corteCell2.alignment = { horizontal: 'center', vertical: 'middle' };
    detailRowIdx++;

    const advisorRow2 = wsDetails.getRow(detailRowIdx);
    wsDetails.mergeCells(detailRowIdx, 1, detailRowIdx, 13);
    const advisorCell2 = advisorRow2.getCell(1);
    advisorCell2.value = `Asesor: ${report.advisorName || 'Todos los Asesores'}`;
    advisorCell2.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BRAND.darkText } };
    advisorCell2.alignment = { horizontal: 'center', vertical: 'middle' };
    detailRowIdx += 2;

    for (const section of report.sections) {
      if (section.affiliateDetails.length === 0) continue;
      detailRowIdx = this.writeDetailsSection(wsDetails, section, detailRowIdx);
      detailRowIdx += 2;
    }

    detailRowIdx++;
    detailRowIdx = this.renderExcelGrandTotal(wsDetails, 13, report, detailRowIdx);

    // Sheet 2 Footer
    detailRowIdx += 3;
    const footerRow2 = wsDetails.getRow(detailRowIdx);
    wsDetails.mergeCells(detailRowIdx, 1, detailRowIdx, 13);
    const footerCell2 = footerRow2.getCell(1);
    footerCell2.value = 'P/Administración SIRCA';
    footerCell2.font = {
      name: 'Calibri',
      size: 10,
      italic: true,
      color: { argb: BRAND.lightText },
    };
    footerCell2.alignment = { horizontal: 'center' };

    return finishWorkbook(workbook);
  }

  /**
   * Helper to write detailed affiliates table for a single section in Excel.
   */
  private writeDetailsSection(
    ws: ExcelJS.Worksheet,
    section: ReportSection,
    startRow: number,
  ): number {
    let currentRow = startRow;

    // Section title bar
    const titleRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, 13);
    const titleCell = titleRow.getCell(1);
    titleCell.value = `${section.title} (${section.affiliateDetails.length} AFILIADOS)`;
    titleCell.font = { name: 'Calibri', size: 12, bold: true, color: { argb: BRAND.white } };
    titleCell.alignment = { horizontal: 'left', vertical: 'middle' };
    titleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: BRAND.primaryGreen },
    };
    titleRow.height = 24;
    currentRow++;

    // Table Headers
    const headers = [
      'ASESOR',
      'CÓDIGO CONTRATO',
      'CÓDIGO ANTERIOR',
      'CÉDULA AFILIADO',
      'NOMBRE AFILIADO',
      'CARTERA',
      'PLAN DE SALUD',
      'IMPORTE MENSUAL',
      'COMISIÓN PLAN',
      'COMISIÓN ASESOR ($)',
      'MES FACTURADO',
      'FECHA AFILIACIÓN',
      'FECHA OPERACIÓN',
    ];
    const headerRow = ws.getRow(currentRow);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.white } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: BRAND.primaryGreen },
      };
      cell.border = this.thinBorder();
    });
    headerRow.height = 22;
    currentRow++;

    let sectionPlanAmount = 0;
    let sectionCommissionAmount = 0;
    let sectionAdvisorCommissionAmount = 0;

    section.affiliateDetails.forEach((aff, idx) => {
      const dataRow = ws.getRow(currentRow);
      const isAlt = idx % 2 === 1;

      dataRow.getCell(1).value = aff.fullAdvisorName;
      dataRow.getCell(2).value = aff.contractCode;
      dataRow.getCell(3).value = aff.legacyCode || '';
      dataRow.getCell(4).value = aff.affiliateCard;
      dataRow.getCell(5).value = aff.affiliateName;
      dataRow.getCell(6).value = aff.portfolioCode;
      dataRow.getCell(7).value = aff.planName;

      dataRow.getCell(8).value = aff.planAmount;
      dataRow.getCell(8).numFmt = '$#,##0.00';

      dataRow.getCell(9).value = aff.commissionAmount;
      dataRow.getCell(9).numFmt = '$#,##0.00';

      dataRow.getCell(10).value = aff.advisorCommissionAmount;
      dataRow.getCell(10).numFmt = '$#,##0.00';

      dataRow.getCell(11).value = aff.billingMonth;
      dataRow.getCell(12).value = aff.affiliationDate;
      dataRow.getCell(13).value = aff.operationDate;

      // Alignments
      dataRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
      dataRow.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
      dataRow.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
      dataRow.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
      dataRow.getCell(5).alignment = { horizontal: 'left', vertical: 'middle' };
      dataRow.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' };
      dataRow.getCell(7).alignment = { horizontal: 'left', vertical: 'middle' };
      dataRow.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' };
      dataRow.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' };
      dataRow.getCell(10).alignment = { horizontal: 'right', vertical: 'middle' };
      dataRow.getCell(11).alignment = { horizontal: 'center', vertical: 'middle' };
      dataRow.getCell(12).alignment = { horizontal: 'center', vertical: 'middle' };
      dataRow.getCell(13).alignment = { horizontal: 'center', vertical: 'middle' };

      for (let c = 1; c <= 13; c++) {
        const cell = dataRow.getCell(c);
        cell.font = { name: 'Calibri', size: 10, color: { argb: BRAND.darkText } };
        cell.border = this.thinBorder();
        if (isAlt) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: BRAND.altBackground },
          };
        }
      }

      sectionPlanAmount += aff.planAmount;
      sectionCommissionAmount += aff.commissionAmount;
      sectionAdvisorCommissionAmount += aff.advisorCommissionAmount;
      currentRow++;
    });

    // Subtotal Row
    const subtotalRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, 7);
    const subLabelCell = subtotalRow.getCell(1);
    subLabelCell.value = `SUBTOTAL ${section.title} (${section.affiliateDetails.length} AFILIADOS)`;
    subLabelCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.darkText } };
    subLabelCell.alignment = { horizontal: 'right', vertical: 'middle' };

    subtotalRow.getCell(8).value = sectionPlanAmount;
    subtotalRow.getCell(8).numFmt = '$#,##0.00';
    subtotalRow.getCell(8).font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: BRAND.darkText },
    };
    subtotalRow.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' };

    subtotalRow.getCell(9).value = sectionCommissionAmount;
    subtotalRow.getCell(9).numFmt = '$#,##0.00';
    subtotalRow.getCell(9).font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: BRAND.darkText },
    };
    subtotalRow.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' };

    subtotalRow.getCell(10).value = sectionAdvisorCommissionAmount;
    subtotalRow.getCell(10).numFmt = '$#,##0.00';
    subtotalRow.getCell(10).font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: BRAND.darkText },
    };
    subtotalRow.getCell(10).alignment = { horizontal: 'right', vertical: 'middle' };

    subtotalRow.getCell(11).value = '';
    subtotalRow.getCell(12).value = '';
    subtotalRow.getCell(13).value = '';

    for (let c = 1; c <= 13; c++) {
      const cell = subtotalRow.getCell(c);
      cell.border = this.thinBorder();
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'e8f5e9' },
      };
    }
    currentRow++;

    return currentRow;
  }

  /**
   * Helper to load and render the logo in Excel.
   */
  private renderLogo(
    workbook: ExcelJS.Workbook,
    ws: ExcelJS.Worksheet,
    logoPath: string | null,
  ): void {
    if (!logoPath) return;
    const logoId = workbook.addImage({ filename: logoPath, extension: 'png' });
    ws.addImage(logoId, {
      tl: { col: 0, row: 0 },
      ext: { width: 180, height: 60 },
    });
  }

  /**
   * Helper to render Title/Subtitle Excel headers.
   */
  private renderExcelHeaders(
    ws: ExcelJS.Worksheet,
    report: SipCommissionReport,
    totalCols: number,
    startRow: number,
  ): number {
    let currentRow = startRow;

    // Title: RESUMEN MENSUAL
    const titleRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, totalCols);
    const titleCell = titleRow.getCell(1);
    titleCell.value = 'RESUMEN MENSUAL DE COMISIONES SIP';
    titleCell.font = { name: 'Calibri', size: 16, bold: true, color: { argb: BRAND.primaryGreen } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    titleRow.height = 30;
    currentRow++;

    // Subtitle: Company name
    const companyRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, totalCols);
    const companyCell = companyRow.getCell(1);
    companyCell.value = 'Salud Integral El Rosario C.A.';
    companyCell.font = { name: 'Calibri', size: 11, color: { argb: BRAND.mediumText } };
    companyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    currentRow++;

    // Corte dates
    const corteRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, totalCols);
    const corteCell = corteRow.getCell(1);
    corteCell.value = `Corte: Del ${formatDateES(report.startDate)} Al ${formatDateES(report.endDate)}`;
    corteCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BRAND.darkText } };
    corteCell.alignment = { horizontal: 'center', vertical: 'middle' };
    currentRow++;

    // Advisor
    const advisorRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, totalCols);
    const advisorCell = advisorRow.getCell(1);
    advisorCell.value = `Asesor: ${report.advisorName || 'Todos los Asesores'}`;
    advisorCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BRAND.darkText } };
    advisorCell.alignment = { horizontal: 'center', vertical: 'middle' };
    currentRow += 2; // extra blank row

    return currentRow;
  }

  /**
   * Helper to render Excel grand total rows: total commission ($), exchange rate (BCV), and total in Bs.
   */
  private renderExcelGrandTotal(
    ws: ExcelJS.Worksheet,
    totalCols: number,
    report: SipCommissionReport,
    currentRow: number,
  ): number {
    // 1. Total en USD
    const grandRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, totalCols - 1);
    const grandLabelCell = grandRow.getCell(1);
    grandLabelCell.value = 'TOTAL MONTO A PAGAR POR COMISIONES AL CORTE ($)';
    applyGrandTotalStyle(grandLabelCell, 'right');
    grandLabelCell.font = { ...grandLabelCell.font, size: 12 };

    const grandValueCell = grandRow.getCell(totalCols);
    grandValueCell.value = report.grandTotalCommission;
    grandValueCell.numFmt = '$#,##0.00';
    applyGrandTotalStyle(grandValueCell, 'center');
    grandValueCell.font = { ...grandValueCell.font, size: 12 };
    grandRow.height = 26;

    for (let c = 1; c <= totalCols; c++) {
      grandRow.getCell(c).border = this.thinBorder();
    }

    // 2. Tasa del Dólar y Total en Bs.
    if (report.exchangeRate !== undefined) {
      currentRow++;
      const rateRow = ws.getRow(currentRow);
      ws.mergeCells(currentRow, 1, currentRow, totalCols - 1);
      const rateLabelCell = rateRow.getCell(1);
      const rateDateText = report.exchangeRateDate
        ? ` (BCV AL ${formatDateES(report.exchangeRateDate)})`
        : ' (BCV)';
      rateLabelCell.value = `TASA DEL DÓLAR${rateDateText}`;
      applyGrandTotalStyle(rateLabelCell, 'right');
      rateLabelCell.font = { ...rateLabelCell.font, size: 12 };

      const rateValueCell = rateRow.getCell(totalCols);
      rateValueCell.value = report.exchangeRate;
      rateValueCell.numFmt = '"Bs. "#,##0.00';
      applyGrandTotalStyle(rateValueCell, 'center');
      rateValueCell.font = { ...rateValueCell.font, size: 12 };
      rateRow.height = 26;

      for (let c = 1; c <= totalCols; c++) {
        rateRow.getCell(c).border = this.thinBorder();
      }

      currentRow++;
      const bsRow = ws.getRow(currentRow);
      ws.mergeCells(currentRow, 1, currentRow, totalCols - 1);
      const bsLabelCell = bsRow.getCell(1);
      bsLabelCell.value = 'TOTAL MONTO A PAGAR EN BOLÍVARES (Bs.)';
      applyGrandTotalStyle(bsLabelCell, 'right');
      bsLabelCell.font = { ...bsLabelCell.font, size: 13 };

      const bsValueCell = bsRow.getCell(totalCols);
      bsValueCell.value =
        report.grandTotalCommissionBs ??
        Number((report.grandTotalCommission * report.exchangeRate).toFixed(2));
      bsValueCell.numFmt = '"Bs. "#,##0.00';
      applyGrandTotalStyle(bsValueCell, 'center');
      bsValueCell.font = { ...bsValueCell.font, size: 13 };
      bsRow.height = 28;

      for (let c = 1; c <= totalCols; c++) {
        bsRow.getCell(c).border = this.thinBorder();
      }
    }

    return currentRow;
  }

  /**
   * Write a single section to the worksheet. Returns the next available row.
   */
  private writeSection(
    ws: ExcelJS.Worksheet,
    section: ReportSection,
    portfolioCodes: string[],
    totalCols: number,
    startRow: number,
  ): number {
    let currentRow = startRow;

    // Section title
    const titleRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, totalCols);
    const titleCell = titleRow.getCell(1);
    titleCell.value = section.title;
    titleCell.font = { name: 'Calibri', size: 12, bold: true, color: { argb: BRAND.white } };
    titleCell.alignment = { horizontal: 'left', vertical: 'middle' };
    titleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: BRAND.primaryGreen },
    };
    titleRow.height = 24;
    currentRow++;

    // Column headers row 1: categories
    const catRow = ws.getRow(currentRow);
    catRow.getCell(1).value = '';
    catRow.getCell(2).value = '';
    catRow.getCell(3).value = '';

    // Merge portfolio columns under "AFILIADOS X CARTERA"
    if (portfolioCodes.length > 0) {
      const pfStart = 4;
      const pfEnd = 3 + portfolioCodes.length;
      ws.mergeCells(currentRow, pfStart, currentRow, pfEnd);
      const pfCell = catRow.getCell(pfStart);
      pfCell.value = 'AFILIADOS X CARTERA';
      pfCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: BRAND.darkText } };
      pfCell.alignment = { horizontal: 'center', vertical: 'middle' };
      pfCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: BRAND.altBackground },
      };
    }

    // Apply style to all header cells
    for (let c = 1; c <= totalCols; c++) {
      const cell = catRow.getCell(c);
      cell.border = this.thinBorder();
      if (!cell.fill || (cell.fill as ExcelJS.FillPattern).pattern !== 'solid') {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: BRAND.altBackground },
        };
      }
    }
    currentRow++;

    // Column headers row 2: actual column names
    const headerRow = ws.getRow(currentRow);
    const headers = [
      'PLANES DE SALUD',
      'IMPORTE MENSUAL',
      'COMISIÓN X AFILIADO',
      ...portfolioCodes,
      'TOTAL AFILIAC.',
      'COMISIÓN TOTAL',
    ];
    headers.forEach((header, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = header;
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.white } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: BRAND.primaryGreen },
      };
      cell.border = this.thinBorder();
    });
    headerRow.height = 22;
    currentRow++;

    // Data rows
    section.rows.forEach((row, idx) => {
      const dataRow = ws.getRow(currentRow);
      const isAlt = idx % 2 === 1;

      const cells: Array<{ value: string | number; numFmt?: string }> = [
        { value: row.planName },
        { value: row.planAmount, numFmt: '$#,##0.00' },
        { value: row.commissionAmount, numFmt: '$#,##0.00' },
        ...portfolioCodes.map((code) => ({
          value: row.affiliatesByPortfolio[code] || 0,
        })),
        { value: row.totalAffiliates },
        { value: row.totalCommission, numFmt: '$#,##0.00' },
      ];

      cells.forEach((cellData, i) => {
        const cell = dataRow.getCell(i + 1);
        cell.value = cellData.value;
        if (cellData.numFmt) cell.numFmt = cellData.numFmt;
        cell.font = { name: 'Calibri', size: 10, color: { argb: BRAND.darkText } };
        cell.alignment = {
          horizontal: i === 0 ? 'left' : 'center',
          vertical: 'middle',
        };
        cell.border = this.thinBorder();
        if (isAlt) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: BRAND.altBackground },
          };
        }
      });
      currentRow++;
    });

    // Subtotal row
    const subtotalRow = ws.getRow(currentRow);
    const subtotalCells: Array<{ value: string | number; numFmt?: string }> = [
      { value: '' },
      { value: '' },
      { value: '' },
      ...portfolioCodes.map((code) => ({
        value: section.subtotalAffiliatesByPortfolio[code] || 0,
      })),
      { value: section.subtotalAffiliates },
      { value: section.subtotalCommission, numFmt: '$#,##0.00' },
    ];

    subtotalCells.forEach((cellData, i) => {
      const cell = subtotalRow.getCell(i + 1);
      cell.value = cellData.value;
      if (cellData.numFmt) cell.numFmt = cellData.numFmt;
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.darkText } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = this.thinBorder();
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'e8f5e9' }, // Light green background
      };
    });
    currentRow++;

    // "MONTO TOTAL POR COMISIONES A PAGAR" row
    const totalLabelRow = ws.getRow(currentRow);
    ws.mergeCells(currentRow, 1, currentRow, totalCols - 1);
    const totalLabelCell = totalLabelRow.getCell(1);
    totalLabelCell.value = 'MONTO TOTAL POR COMISIONES A PAGAR';
    totalLabelCell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: BRAND.primaryGreen },
    };
    totalLabelCell.alignment = { horizontal: 'right', vertical: 'middle' };
    totalLabelCell.border = this.thinBorder();

    const totalValueCell = totalLabelRow.getCell(totalCols);
    totalValueCell.value = section.subtotalCommission;
    totalValueCell.numFmt = '$#,##0.00';
    totalValueCell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: BRAND.primaryGreen },
    };
    totalValueCell.alignment = { horizontal: 'center', vertical: 'middle' };
    totalValueCell.border = this.thinBorder();
    totalLabelRow.height = 22;
    currentRow++;

    return currentRow;
  }

  /** Helper: Create a thin border style (delegates to shared utility) */
  private thinBorder(): Partial<ExcelJS.Borders> {
    return thinBorder();
  }

  /**
   * Generate the formatted PDF report buffer.
   */
  async generatePdf(
    year: number,
    month: number,
    advisorId?: string,
    rateDate?: string,
  ): Promise<Buffer> {
    const report = await this.buildReportData(year, month, advisorId, rateDate);

    const generatedAt = getGeneratedAtTimestamp();
    const logoBase64 = await loadLogoBase64(this.logger);

    // Format fields for handlebars rendering
    const formattedSections = report.sections.map((section) => {
      const sectionPlanAmount = section.affiliateDetails.reduce((s, a) => s + a.planAmount, 0);
      const sectionCommissionAmount = section.affiliateDetails.reduce(
        (s, a) => s + a.commissionAmount,
        0,
      );
      const sectionAdvisorCommissionAmount = section.affiliateDetails.reduce(
        (s, a) => s + a.advisorCommissionAmount,
        0,
      );

      return {
        title: section.title,
        rows: section.rows.map((row) => ({
          planName: row.planName,
          planAmountFormatted: Number(row.planAmount).toFixed(2),
          commissionAmountFormatted: Number(row.commissionAmount).toFixed(2),
          affiliatesByPortfolio: report.portfolioCodes.reduce(
            (acc, code) => {
              acc[code] = row.affiliatesByPortfolio[code] || 0;
              return acc;
            },
            {} as Record<string, number>,
          ),
          totalAffiliates: row.totalAffiliates,
          totalCommissionFormatted: Number(row.totalCommission).toFixed(2),
        })),
        subtotalAffiliatesByPortfolio: section.subtotalAffiliatesByPortfolio,
        subtotalAffiliates: section.subtotalAffiliates,
        subtotalCommissionFormatted: Number(section.subtotalCommission).toFixed(2),
        affiliateDetails: section.affiliateDetails.map((aff) => ({
          ...aff,
          planAmountFormatted: Number(aff.planAmount).toFixed(2),
          commissionAmountFormatted: Number(aff.commissionAmount).toFixed(2),
          advisorCommissionPercentageFormatted: Number(aff.advisorCommissionPercentage).toFixed(2),
          advisorCommissionAmountFormatted: Number(aff.advisorCommissionAmount).toFixed(2),
        })),
        subtotalPlanAmountFormatted: Number(sectionPlanAmount).toFixed(2),
        subtotalAffiliateCommissionFormatted: Number(sectionCommissionAmount).toFixed(2),
        subtotalAdvisorCommissionAmountFormatted: Number(sectionAdvisorCommissionAmount).toFixed(2),
        hasAffiliates: section.affiliateDetails.length > 0,
      };
    });

    const templateData = {
      logo: logoBase64,
      generatedAt,
      startDateES: formatDateES(report.startDate),
      endDateES: formatDateES(report.endDate),
      advisorName: report.advisorName,
      sections: formattedSections,
      portfolioCodes: report.portfolioCodes,
      colspan: 4 + report.portfolioCodes.length,
      grandTotalCommissionFormatted: Number(report.grandTotalCommission).toFixed(2),
      exchangeRate: report.exchangeRate,
      exchangeRateFormatted: report.exchangeRate
        ? Number(report.exchangeRate).toFixed(2)
        : undefined,
      exchangeRateDateES: report.exchangeRateDate
        ? formatDateES(report.exchangeRateDate)
        : undefined,
      grandTotalCommissionBsFormatted:
        report.grandTotalCommissionBs !== undefined
          ? Number(report.grandTotalCommissionBs).toFixed(2)
          : undefined,
    };

    return this.pdfService.generatePdf('sip-commissions', templateData, { landscape: true });
  }
}
