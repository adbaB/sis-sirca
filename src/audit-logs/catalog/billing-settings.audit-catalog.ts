import type { FilesController } from '../../aws/controllers/aws.controller';
import type { InvoiceBillingController } from '../../billing/invoices/controllers/invoice-billing.controller';
import type { InvoiceController } from '../../billing/invoices/controllers/invoice.controller';
import type { PaymentBillingController } from '../../billing/payments/controllers/payments-billing.controller';
import type { SystemSettingsController } from '../../system-settings/system-settings.controller';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { defineControllerCatalog, type AuditCatalogEntries } from './audit-catalog.types';

const M = AUDIT_MODULES;

export const BILLING_SETTINGS_AUDIT_CATALOG: AuditCatalogEntries = [
  ...defineControllerCatalog<PaymentBillingController>('PaymentBillingController', {
    createPayment: {
      module: M.PAYMENTS,
      action: 'PAYMENT_CREATE',
      label: 'Registró pago',
      entityType: 'Payment',
    },
    approvePayment: {
      module: M.PAYMENTS,
      action: 'PAYMENT_APPROVE',
      label: 'Aprobó pago',
      entityType: 'Payment',
      entityIdParam: 'id',
    },
    rejectPayment: {
      module: M.PAYMENTS,
      action: 'PAYMENT_REJECT',
      label: 'Rechazó pago',
      entityType: 'Payment',
      entityIdParam: 'id',
    },
    updatePaymentDate: {
      module: M.PAYMENTS,
      action: 'PAYMENT_UPDATE_DATE',
      label: 'Modificó fecha de pago',
      entityType: 'Payment',
      entityIdParam: 'id',
    },
    updateSurplusStatus: {
      module: M.PAYMENTS,
      action: 'SURPLUS_UPDATE_STATUS',
      label: 'Actualizó estado de saldo a favor',
      entityType: 'Surplus',
      entityIdParam: 'id',
    },
  }),
  ...defineControllerCatalog<InvoiceController>('InvoiceController', {
    generateInvoice: {
      module: M.INVOICES,
      action: 'INVOICE_GENERATE',
      label: 'Generó factura mensual',
      entityType: 'Invoice',
      entityIdParam: 'contractId',
    },
  }),
  ...defineControllerCatalog<InvoiceBillingController>('InvoiceBillingController', {
    recalculateInvoice: {
      module: M.INVOICES,
      action: 'INVOICE_RECALCULATE',
      label: 'Recalculó monto de factura',
      entityType: 'Invoice',
      entityIdParam: 'invoiceId',
    },
    generateInvoice: {
      module: M.INVOICES,
      action: 'INVOICE_GENERATE',
      label: 'Generó factura de contrato',
      entityType: 'Invoice',
      entityIdParam: 'contractId',
    },
    downloadInvoicePdf: {
      module: M.INVOICES,
      action: 'INVOICE_DOWNLOAD_PDF',
      label: 'Descargó PDF de factura',
      entityType: 'Invoice',
      entityIdParam: 'invoiceId',
    },
    addAdditionalCharge: {
      module: M.INVOICES,
      action: 'INVOICE_ADD_CHARGE',
      label: 'Agregó cargo adicional a factura',
      entityType: 'Invoice',
      entityIdParam: 'invoiceId',
    },
    removeAdditionalCharge: {
      module: M.INVOICES,
      action: 'INVOICE_REMOVE_CHARGE',
      label: 'Eliminó cargo adicional de factura',
      entityType: 'Invoice',
      entityIdParam: 'invoiceId',
    },
  }),
  ...defineControllerCatalog<SystemSettingsController>('SystemSettingsController', {
    update: {
      module: M.SETTINGS,
      action: 'SYSTEM_SETTING_UPDATE',
      label: 'Actualizó parámetro del sistema',
      entityType: 'SystemSetting',
      entityIdParam: 'key',
    },
  }),
  ...defineControllerCatalog<FilesController>('FilesController', {
    uploadReceipt: {
      module: M.FILES,
      action: 'FILE_UPLOAD_RECEIPT',
      label: 'Subió comprobante o documento',
      entityType: 'File',
    },
  }),
];
