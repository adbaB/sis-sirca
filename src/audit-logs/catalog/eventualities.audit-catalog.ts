import type { EventualitiesController } from '../../eventualities/controllers/eventualities.controller';
import type { EventualityConsultationController } from '../../eventualities/controllers/eventuality-consultation.controller';
import type { EventualityConsumptionController } from '../../eventualities/controllers/eventuality-consumption.controller';
import type { EventualityHospitalizationController } from '../../eventualities/controllers/eventuality-hospitalization.controller';
import type { EventualityInventoryController } from '../../eventualities/controllers/eventuality-inventory.controller';
import type { EventualityFixedChargeController } from '../../eventualities/controllers/eventuality-fixed-charge.controller';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { defineControllerCatalog, type AuditCatalogEntries } from './audit-catalog.types';

const M = AUDIT_MODULES;

export const EVENTUALITIES_AUDIT_CATALOG: AuditCatalogEntries = [
  ...defineControllerCatalog<EventualitiesController>('EventualitiesController', {
    updateConsumptionAlertConfig: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_UPDATE_ALERT_CONFIG',
      label: 'Actualizó configuración de alerta de consumo',
      entityType: 'SystemSetting',
      isClinical: true,
    },
    createEmergency: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_CREATE_EMERGENCY',
      label: 'Abrió eventualidad de emergencia',
      entityType: 'Eventuality',
      isClinical: true,
    },
    createAps: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_CREATE_APS',
      label: 'Abrió eventualidad APS',
      entityType: 'Eventuality',
      isClinical: true,
    },
    createFromRequests: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_CREATE_FROM_REQUESTS',
      label: 'Creó eventualidad desde órdenes médicas',
      entityType: 'Eventuality',
      isClinical: true,
    },
    createGeneralEventuality: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_CREATE_GENERAL',
      label: 'Abrió eventualidad general',
      entityType: 'Eventuality',
      isClinical: true,
    },
    cancelServiceRequest: {
      module: M.EVENTUALITIES,
      action: 'SERVICE_REQUEST_CANCEL',
      label: 'Canceló orden de servicio médico',
      entityType: 'ServiceRequest',
      entityIdParam: 'requestId',
      isClinical: true,
    },
    approveEmergency: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_APPROVE',
      label: 'Aprobó eventualidad',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    rejectEmergency: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_REJECT',
      label: 'Rechazó eventualidad',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    claimPatient: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_CLAIM_PATIENT',
      label: 'Reclamó paciente en cola APS',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    saveApsConsultation: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_SAVE_APS',
      label: 'Registró atención médica APS',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    uploadMedicalReport: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_UPLOAD_MEDICAL_REPORT',
      label: 'Subió informe médico a eventualidad',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    updateMedicalReportData: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_UPDATE_MEDICAL_REPORT',
      label: 'Actualizó datos de informe médico',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
  }),
  ...defineControllerCatalog<EventualityConsultationController>(
    'EventualityConsultationController',
    {
      scheduleConsultation: {
        module: M.EVENTUALITIES,
        action: 'CONSULTATION_SCHEDULE',
        label: 'Agendó consulta médica',
        entityType: 'Eventuality',
        isClinical: true,
      },
      rescheduleConsultation: {
        module: M.EVENTUALITIES,
        action: 'CONSULTATION_RESCHEDULE',
        label: 'Reagendó consulta médica',
        entityType: 'Eventuality',
        entityIdParam: 'id',
        isClinical: true,
      },
      cancelConsultation: {
        module: M.EVENTUALITIES,
        action: 'CONSULTATION_CANCEL',
        label: 'Canceló consulta médica',
        entityType: 'Eventuality',
        entityIdParam: 'id',
        isClinical: true,
      },
    },
  ),
  ...defineControllerCatalog<EventualityConsumptionController>('EventualityConsumptionController', {
    uploadConsumptionFile: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_UPLOAD_CONSUMPTION',
      label: 'Cargó hoja de consumo médico',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    updateExtractionDetails: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_UPDATE_CONSUMPTION',
      label: 'Actualizó renglones de hoja de consumo',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    recalculateConsumptionByDate: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_RECALCULATE_RATE',
      label: 'Recalculó consumo por tasa BCV',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    extractProviderInvoice: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_EXTRACT_PROVIDER_INVOICE',
      label: 'Extrajo factura de proveedor por OCR',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    addProviderInvoice: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_ADD_PROVIDER_INVOICE',
      label: 'Registró factura de proveedor',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    finalizeEmergency: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_FINALIZE',
      label: 'Finalizó y cerró eventualidad',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
  }),
  ...defineControllerCatalog<EventualityHospitalizationController>(
    'EventualityHospitalizationController',
    {
      requestHospitalization: {
        module: M.EVENTUALITIES,
        action: 'EVENTUALITY_REQUEST_HOSPITALIZATION',
        label: 'Solicitó hospitalización',
        entityType: 'Eventuality',
        isClinical: true,
      },
    },
  ),
  ...defineControllerCatalog<EventualityInventoryController>('EventualityInventoryController', {
    dispatchFromInventory: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_INVENTORY_DISPATCH',
      label: 'Despachó insumos de inventario a eventualidad',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    returnToInventory: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_INVENTORY_RETURN',
      label: 'Devolvió insumos al inventario desde eventualidad',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
  }),
  ...defineControllerCatalog<EventualityFixedChargeController>('EventualityFixedChargeController', {
    create: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_FIXED_CHARGE_CREATE',
      label: 'Creó cargo fijo por tipo de eventualidad',
      entityType: 'EventualityTypeFixedCharge',
      isClinical: false,
    },
    update: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_FIXED_CHARGE_UPDATE',
      label: 'Actualizó cargo fijo por tipo de eventualidad',
      entityType: 'EventualityTypeFixedCharge',
      entityIdParam: 'id',
      isClinical: false,
    },
    remove: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_FIXED_CHARGE_DELETE',
      label: 'Eliminó cargo fijo por tipo de eventualidad',
      entityType: 'EventualityTypeFixedCharge',
      entityIdParam: 'id',
      isClinical: false,
    },
  }),
];
