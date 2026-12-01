import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Invoice } from '../billing/invoices/entities/invoice.entity';
import { PaymentStatus } from '../billing/payments/entities/payment.entity';
import { formatDateES, getCaracasDateTime } from '../common/utils/date.util';
import { ContractStatus } from '../contracts/entities/contract.entity';
import { PdfService } from '../pdf/services/pdf.service';
import {
  ContractReportRow,
  renderContractReportExcel,
} from './helpers/contract-report-excel.helper';
import { getGeneratedAtTimestamp, loadLogoBase64, MONTH_NAMES_ES } from './report-utils';

export type { ContractReportRow };

const STATUS_CLASS_MAP: Record<string, string> = {
  PAID: 'paid',
  PARTIAL: 'partial',
  PENDING: 'pending',
  CANCELLED: 'cancelled',
};

const STATUS_LABEL_MAP: Record<string, string> = {
  PAID: 'PAGADO',
  PARTIAL: 'PARCIAL',
  PENDING: 'PENDIENTE',
  CANCELLED: 'ANULADO',
};

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    @InjectRepository(Invoice)
    private readonly invoiceRepository: Repository<Invoice>,
    private readonly pdfService: PdfService,
  ) {}

  async getContractDetailReport(year: number, month: number): Promise<ContractReportRow[]> {
    const billingMonth = `${year}-${String(month).padStart(2, '0')}`;

    const invoices = await this.invoiceRepository.find({
      where: {
        billingMonth,
        contract: {
          status: In([ContractStatus.ACTIVE, ContractStatus.SUSPENDED]),
          isInternalStaff: false,
        },
      },
      relations: {
        contract: {
          advisor: true,
          contractPersons: {
            person: true,
          },
        },
        payments: true,
      },
    });

    return invoices.map((invoice) => this.mapInvoiceToRow(invoice));
  }

  private mapInvoiceToRow(invoice: Invoice): ContractReportRow {
    const contract = invoice.contract;
    const titularCp = contract.contractPersons?.find((cp) => cp.isBillingOwner);
    const titular = titularCp?.person
      ? `${titularCp.person.typeIdentityCard}-${titularCp.person.identityCard} ${titularCp.person.name}`
      : 'Sin titular';

    const completedPayments = (invoice.payments || []).filter(
      (p) => p.status === PaymentStatus.COMPLETED,
    );
    const paidAmountUsd = completedPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const paidAmountBs = completedPayments.reduce((sum, p) => sum + Number(p.amountBs || 0), 0);

    const lastPayment = completedPayments
      .filter((p) => p.paymentDate)
      .sort(
        (a, b) =>
          getCaracasDateTime(b.paymentDate).toMillis() -
          getCaracasDateTime(a.paymentDate).toMillis(),
      )[0];
    const paymentDate = lastPayment ? formatDateES(lastPayment.paymentDate, 'dd/MM/yyyy') : null;

    return {
      contractCode: contract.code,
      titular,
      monthlyAmount: Number(contract.monthlyAmount),
      totalAmount: Number(invoice.totalAmount),
      paidAmountUsd,
      paidAmountBs,
      invoiceStatus: STATUS_LABEL_MAP[invoice.status] || invoice.status,
      isPaid: invoice.status === 'PAID',
      paymentDate,
      monthlyAmountFormatted: Number(contract.monthlyAmount).toFixed(2),
      totalAmountFormatted: Number(invoice.totalAmount).toFixed(2),
      paidAmountUsdFormatted: paidAmountUsd.toFixed(2),
      paidAmountBsFormatted: paidAmountBs.toFixed(2),
      statusClass: STATUS_CLASS_MAP[invoice.status] || 'pending',
      advisorName: contract.advisor
        ? `${contract.advisor.name} (${contract.advisor.code})`
        : 'Sin asesor',
    };
  }

  async generateExcel(year: number, month: number): Promise<Buffer> {
    const rows = await this.getContractDetailReport(year, month);
    const monthLabel = MONTH_NAMES_ES[month - 1] || '';
    return renderContractReportExcel(rows, monthLabel, year);
  }

  async generatePdf(year: number, month: number): Promise<Buffer> {
    const rows = await this.getContractDetailReport(year, month);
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
      },
      { landscape: true },
    );
  }
}
