import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import { In, Repository } from 'typeorm';
import { PaymentStatus } from '../billing/payments/entities/payment.entity';
import { Invoice } from '../billing/invoices/entities/invoice.entity';
import { ContractStatus } from '../contracts/entities/contract.entity';
import { PersonRole } from '../contracts/entities/contract-person.entity';
import { PdfService } from '../pdf/services/pdf.service';
import {
  applyDataCellStyle,
  applyGrandTotalStyle,
  applyTableHeaderStyle,
  applyTitleRowStyle,
  BRAND_COLORS,
  createWorkbook,
  finishWorkbook,
  getGeneratedAtTimestamp,
  loadLogoBase64,
  MONTH_NAMES_ES,
} from './report-utils';
import { formatDateES, getCaracasDateTime } from '../common/utils/date.util';

interface ContractReportRow {
  contractCode: string;
  titular: string;
  contractStatus: string;
  contractStatusClass: string;
  beneficiariesCount: number;
  monthlyAmount: number;
  totalAmount: number;
  paidAmountUsd: number;
  paidAmountBs: number;
  invoiceStatus: string;
  isPaid: boolean;
  paymentDate: string | null;
  advisorName: string;
  // Pre-processed fields for the PDF template
  monthlyAmountFormatted: string;
  totalAmountFormatted: string;
  paidAmountUsdFormatted: string;
  paidAmountBsFormatted: string;
  statusClass: string;
}

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    @InjectRepository(Invoice)
    private readonly invoiceRepository: Repository<Invoice>,
    private readonly pdfService: PdfService,
  ) {}

  async getContractDetailReport(
    year: number,
    month: number,
    includeInactive = false,
  ): Promise<ContractReportRow[]> {
    const billingMonth = `${year}-${String(month).padStart(2, '0')}`;
    const allowedStatuses = includeInactive
      ? [ContractStatus.ACTIVE, ContractStatus.SUSPENDED, ContractStatus.INACTIVE]
      : [ContractStatus.ACTIVE, ContractStatus.SUSPENDED];

    const invoices = await this.invoiceRepository.find({
      where: {
        billingMonth,
        contract: {
          status: In(allowedStatuses),
        },
      },
      relations: [
        'contract',
        'contract.advisor',
        'contract.contractPersons',
        'contract.contractPersons.person',
        'payments',
      ],
    });

    const contractStatusClassMap: Record<string, string> = {
      [ContractStatus.ACTIVE]: 'active',
      [ContractStatus.SUSPENDED]: 'suspended',
      [ContractStatus.INACTIVE]: 'inactive',
    };

    const contractStatusLabelMap: Record<string, string> = {
      [ContractStatus.ACTIVE]: 'ACTIVO',
      [ContractStatus.SUSPENDED]: 'SUSPENDIDO',
      [ContractStatus.INACTIVE]: 'INACTIVO',
    };

    return invoices.map((invoice) => {
      const contract = invoice.contract;

      // Find the TITULAR person
      const titularCp = contract.contractPersons?.find((cp) => cp.isBillingOwner);
      const titular = titularCp?.person
        ? `${titularCp.person.typeIdentityCard}-${titularCp.person.identityCard} ${titularCp.person.name}`
        : 'Sin titular';

      // Count active beneficiaries (1 per AFILIADO, 0 for TITULAR)
      const beneficiariesCount = (contract.contractPersons ?? []).reduce(
        (sum, cp) => sum + (cp.person != null && cp.role === PersonRole.AFILIADO ? 1 : 0),
        0,
      );

      // Sum completed payments
      const completedPayments = (invoice.payments || []).filter(
        (p) => p.status === PaymentStatus.COMPLETED,
      );
      const paidAmountUsd = completedPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const paidAmountBs = completedPayments.reduce((sum, p) => sum + Number(p.amountBs || 0), 0);

      // Last completed payment date
      const lastPayment = completedPayments
        .filter((p) => p.paymentDate)
        .sort(
          (a, b) =>
            getCaracasDateTime(b.paymentDate).toMillis() -
            getCaracasDateTime(a.paymentDate).toMillis(),
        )[0];
      const paymentDate = lastPayment ? formatDateES(lastPayment.paymentDate, 'dd/MM/yyyy') : null;

      // Status class for PDF styling
      const statusMap: Record<string, string> = {
        PAID: 'paid',
        PARTIAL: 'partial',
        PENDING: 'pending',
        CANCELLED: 'cancelled',
      };

      // Spanish translations for report exports
      const statusLabelMap: Record<string, string> = {
        PAID: 'PAGADO',
        PARTIAL: 'PARCIAL',
        PENDING: 'PENDIENTE',
        CANCELLED: 'ANULADO',
      };

      return {
        contractCode: contract.code,
        titular,
        contractStatus: contractStatusLabelMap[contract.status] || contract.status,
        contractStatusClass: contractStatusClassMap[contract.status] || 'inactive',
        beneficiariesCount,
        monthlyAmount: Number(contract.monthlyAmount),
        totalAmount: Number(invoice.totalAmount),
        paidAmountUsd,
        paidAmountBs,
        invoiceStatus: statusLabelMap[invoice.status] || invoice.status,
        isPaid: invoice.status === 'PAID',
        paymentDate,
        monthlyAmountFormatted: Number(contract.monthlyAmount).toFixed(2),
        totalAmountFormatted: Number(invoice.totalAmount).toFixed(2),
        paidAmountUsdFormatted: paidAmountUsd.toFixed(2),
        paidAmountBsFormatted: paidAmountBs.toFixed(2),
        statusClass: statusMap[invoice.status] || 'pending',
        advisorName: contract.advisor
          ? `${contract.advisor.name} (${contract.advisor.code})`
          : 'Sin asesor',
      };
    });
  }

  async generateExcel(year: number, month: number, includeInactive = false): Promise<Buffer> {
    const rows = await this.getContractDetailReport(year, month, includeInactive);
    const monthLabel = MONTH_NAMES_ES[month - 1] || '';
    const { workbook, ws } = createWorkbook('Contratos');
    const totalCols = 12;

    this.renderTitleAndSubheaders(ws, monthLabel, year, totalCols, includeInactive);
    this.renderTableHeaders(ws, totalCols);
    const sums = this.renderDataRows(ws, rows, totalCols);
    this.renderGrandTotal(ws, sums, totalCols);

    // Set columns widths
    ws.getColumn(1).width = 18; // Código Contrato
    ws.getColumn(2).width = 35; // Titular
    ws.getColumn(3).width = 18; // Estado Contrato
    ws.getColumn(4).width = 16; // Beneficiarios
    ws.getColumn(5).width = 20; // Monto Mensual
    ws.getColumn(6).width = 20; // Total Factura
    ws.getColumn(7).width = 20; // Monto Pagado ($)
    ws.getColumn(8).width = 20; // Monto Pagado (Bs)
    ws.getColumn(9).width = 18; // Estado Factura
    ws.getColumn(10).width = 10; // Pagado
    ws.getColumn(11).width = 16; // Fecha de Pago
    ws.getColumn(12).width = 35; // Nombre del Asesor

    return finishWorkbook(workbook);
  }

  private renderTitleAndSubheaders(
    ws: ExcelJS.Worksheet,
    monthLabel: string,
    year: number,
    totalCols: number,
    includeInactive: boolean,
  ): void {
    const titleRow = ws.addRow([
      `REPORTE DE DETALLE DE CONTRATOS - ${monthLabel.toUpperCase()} ${year}`,
    ]);
    ws.mergeCells(1, 1, 1, totalCols);
    applyTitleRowStyle(titleRow.getCell(1));
    titleRow.height = 40;

    const generatedAt = getGeneratedAtTimestamp();
    const infoText = includeInactive
      ? `Generado: ${generatedAt} | Incluye contratos inactivos`
      : `Generado: ${generatedAt}`;
    const infoRow = ws.addRow([infoText]);
    ws.mergeCells(2, 1, 2, totalCols);
    infoRow.getCell(1).font = {
      name: 'Calibri',
      size: 10,
      italic: true,
      color: { argb: `FF${BRAND_COLORS.mediumText}` },
    };
    infoRow.height = 20;

    ws.addRow([]); // Blank row
  }

  private renderTableHeaders(ws: ExcelJS.Worksheet, totalCols: number): void {
    const headers = [
      'CÓDIGO CONTRATO',
      'TITULAR',
      'ESTADO CONTRATO',
      'BENEFICIARIOS',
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
    for (let c = 1; c <= totalCols; c++) {
      applyTableHeaderStyle(headerRow.getCell(c));
    }
  }

  private renderDataRows(
    ws: ExcelJS.Worksheet,
    rows: ContractReportRow[],
    totalCols: number,
  ): {
    beneficiariesCountSum: number;
    monthlyAmountSum: number;
    totalFacturaSum: number;
    paidAmountUsdSum: number;
    paidAmountBsSum: number;
  } {
    let beneficiariesCountSum = 0;
    let monthlyAmountSum = 0;
    let totalFacturaSum = 0;
    let paidAmountUsdSum = 0;
    let paidAmountBsSum = 0;

    for (const r of rows) {
      const rowData = [
        r.contractCode,
        r.titular,
        r.contractStatus,
        r.beneficiariesCount,
        r.monthlyAmount,
        r.totalAmount,
        r.paidAmountUsd,
        r.paidAmountBs,
        r.invoiceStatus,
        r.isPaid ? 'Sí' : 'No',
        r.paymentDate || '',
        r.advisorName,
      ];
      const row = ws.addRow(rowData);
      row.height = 20;

      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(2).alignment = { horizontal: 'left' };
      row.getCell(3).alignment = { horizontal: 'center' };
      row.getCell(4).alignment = { horizontal: 'center' };
      row.getCell(4).numFmt = '#,##0';
      row.getCell(5).alignment = { horizontal: 'right' };
      row.getCell(5).numFmt = '$#,##0.00';
      row.getCell(6).alignment = { horizontal: 'right' };
      row.getCell(6).numFmt = '$#,##0.00';
      row.getCell(7).alignment = { horizontal: 'right' };
      row.getCell(7).numFmt = '$#,##0.00';
      row.getCell(8).alignment = { horizontal: 'right' };
      row.getCell(8).numFmt = '$#,##0.00';
      row.getCell(9).alignment = { horizontal: 'center' };
      row.getCell(10).alignment = { horizontal: 'center' };
      row.getCell(11).alignment = { horizontal: 'center' };
      row.getCell(12).alignment = { horizontal: 'left' };

      for (let c = 1; c <= totalCols; c++) {
        applyDataCellStyle(row.getCell(c));
      }

      beneficiariesCountSum += r.beneficiariesCount;
      monthlyAmountSum += r.monthlyAmount;
      totalFacturaSum += r.totalAmount;
      paidAmountUsdSum += r.paidAmountUsd;
      paidAmountBsSum += r.paidAmountBs;
    }

    return {
      beneficiariesCountSum,
      monthlyAmountSum,
      totalFacturaSum,
      paidAmountUsdSum,
      paidAmountBsSum,
    };
  }

  private renderGrandTotal(
    ws: ExcelJS.Worksheet,
    sums: {
      beneficiariesCountSum: number;
      monthlyAmountSum: number;
      totalFacturaSum: number;
      paidAmountUsdSum: number;
      paidAmountBsSum: number;
    },
    totalCols: number,
  ): void {
    const grandTotalRow = ws.addRow([
      'TOTAL GENERAL',
      '',
      '',
      sums.beneficiariesCountSum,
      sums.monthlyAmountSum,
      sums.totalFacturaSum,
      sums.paidAmountUsdSum,
      sums.paidAmountBsSum,
      '',
      '',
      '',
      '',
    ]);
    ws.mergeCells(grandTotalRow.number, 1, grandTotalRow.number, 3);
    grandTotalRow.height = 24;

    for (let c = 1; c <= totalCols; c++) {
      const align = c === 1 ? 'left' : c === 4 ? 'center' : 'right';
      applyGrandTotalStyle(grandTotalRow.getCell(c), align);
    }

    grandTotalRow.getCell(4).numFmt = '#,##0';
    grandTotalRow.getCell(5).numFmt = '$#,##0.00';
    grandTotalRow.getCell(6).numFmt = '$#,##0.00';
    grandTotalRow.getCell(7).numFmt = '$#,##0.00';
    grandTotalRow.getCell(8).numFmt = '$#,##0.00';
  }

  async generatePdf(year: number, month: number, includeInactive = false): Promise<Buffer> {
    const rows = await this.getContractDetailReport(year, month, includeInactive);
    const monthLabel = MONTH_NAMES_ES[month - 1] || '';
    const generatedAt = getGeneratedAtTimestamp();
    const logoBase64 = await loadLogoBase64(this.logger);

    return this.pdfService.generatePdf(
      'contract-report',
      {
        rows,
        month,
        year,
        monthLabel,
        generatedAt,
        logo: logoBase64,
        includeInactive,
      },
      { landscape: true },
    );
  }
}
