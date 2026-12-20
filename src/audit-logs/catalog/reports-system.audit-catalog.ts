import type { EventualityReportsController } from '../../reports/controllers/eventuality-reports.controller';
import type { InventoryReportsController } from '../../reports/controllers/inventory-reports.controller';
import type { ReportsController } from '../../reports/reports.controller';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { defineControllerCatalog, type AuditCatalogEntries } from './audit-catalog.types';

const M = AUDIT_MODULES;

export const REPORTS_SYSTEM_AUDIT_CATALOG: AuditCatalogEntries = [
  ...defineControllerCatalog<ReportsController>('ReportsController', {
    downloadExcel: {
      module: M.REPORTS,
      action: 'REPORT_CONTRACTS_EXCEL',
      label: 'Exportó reporte Excel de contratos',
      entityType: 'Report',
    },
    downloadPdf: {
      module: M.REPORTS,
      action: 'REPORT_CONTRACTS_PDF',
      label: 'Exportó reporte PDF de contratos',
      entityType: 'Report',
    },
    downloadSipCommissionsExcel: {
      module: M.REPORTS,
      action: 'REPORT_SIP_EXCEL',
      label: 'Exportó reporte Excel de comisiones SIP',
      entityType: 'Report',
    },
    downloadSipCommissionsPdf: {
      module: M.REPORTS,
      action: 'REPORT_SIP_PDF',
      label: 'Exportó reporte PDF de comisiones SIP',
      entityType: 'Report',
    },
    downloadAdvisorPaymentsExcel: {
      module: M.REPORTS,
      action: 'REPORT_ADVISOR_PAYMENTS_EXCEL',
      label: 'Exportó reporte Excel de pagos a asesores',
      entityType: 'Report',
    },
    downloadAdvisorPaymentsPdf: {
      module: M.REPORTS,
      action: 'REPORT_ADVISOR_PAYMENTS_PDF',
      label: 'Exportó reporte PDF de pagos a asesores',
      entityType: 'Report',
    },
    downloadProjectionExcel: {
      module: M.REPORTS,
      action: 'REPORT_PROJECTION_EXCEL',
      label: 'Exportó reporte Excel de proyección',
      entityType: 'Report',
    },
    downloadProjectionPdf: {
      module: M.REPORTS,
      action: 'REPORT_PROJECTION_PDF',
      label: 'Exportó reporte PDF de proyección',
      entityType: 'Report',
    },
    downloadAffiliationsExcel: {
      module: M.REPORTS,
      action: 'REPORT_AFFILIATIONS_EXCEL',
      label: 'Exportó reporte Excel de afiliaciones',
      entityType: 'Report',
    },
    downloadAffiliationsPdf: {
      module: M.REPORTS,
      action: 'REPORT_AFFILIATIONS_PDF',
      label: 'Exportó reporte PDF de afiliaciones',
      entityType: 'Report',
    },
  }),
  ...defineControllerCatalog<EventualityReportsController>('EventualityReportsController', {
    downloadGeneralExcel: {
      module: M.REPORTS,
      action: 'REPORT_EVENTUALITY_GENERAL_EXCEL',
      label: 'Exportó estado general Excel de eventualidades',
      entityType: 'Report',
      isClinical: true,
    },
    downloadGeneralPdf: {
      module: M.REPORTS,
      action: 'REPORT_EVENTUALITY_GENERAL_PDF',
      label: 'Exportó estado general PDF de eventualidades',
      entityType: 'Report',
      isClinical: true,
    },
    downloadDetailedExcel: {
      module: M.REPORTS,
      action: 'REPORT_EVENTUALITY_DETAILED_EXCEL',
      label: 'Exportó estado detallado Excel de eventualidades',
      entityType: 'Report',
      isClinical: true,
    },
    downloadDetailedPdf: {
      module: M.REPORTS,
      action: 'REPORT_EVENTUALITY_DETAILED_PDF',
      label: 'Exportó estado detallado PDF de eventualidades',
      entityType: 'Report',
      isClinical: true,
    },
  }),
  ...defineControllerCatalog<InventoryReportsController>('InventoryReportsController', {
    downloadConsolidatedExcel: {
      module: M.REPORTS,
      action: 'REPORT_INVENTORY_EXCEL',
      label: 'Exportó reporte Excel de inventario',
      entityType: 'Report',
    },
    downloadConsolidatedPdf: {
      module: M.REPORTS,
      action: 'REPORT_INVENTORY_PDF',
      label: 'Exportó reporte PDF de inventario',
      entityType: 'Report',
    },
    downloadValuationBsExcel: {
      module: M.REPORTS,
      action: 'REPORT_INVENTORY_VALUATION_BS_EXCEL',
      label: 'Exportó inventario valorizado en Bolívares (Excel)',
      entityType: 'Report',
    },
    downloadValuationBsPdf: {
      module: M.REPORTS,
      action: 'REPORT_INVENTORY_VALUATION_BS_PDF',
      label: 'Exportó inventario valorizado en Bolívares (PDF)',
      entityType: 'Report',
    },
  }),
];

/**
 * Endpoints POST técnicos o de pre-evaluación de solo lectura excluidos de auditoría HTTP.
 */
export const AUDIT_EXCLUDED_HANDLERS: ReadonlySet<string> = new Set([
  'ContractsController.evaluateHealthExclusions',
  'CorporateContractsController.parseBulkBeneficiaries',
  'PaymentBillingController.analyzeReceipt',
  'ChatbotController.handleWebhook',
  'ChatbotController.handleFlowEndpoint',
  'ChatbotAnalyticsController.checkInteractions',
  'EventualityClinicalDictationController.structureClinicalDictation',
]);
