import type { DoctorsController } from '../../doctors/doctors.controller';
import type { EventualityCancellationController } from '../../eventualities/controllers/eventuality-cancellation.controller';
import type { EventualityInterconsultationController } from '../../eventualities/controllers/eventuality-interconsultation.controller';
import type { EventualityPdfController } from '../../eventualities/controllers/eventuality-pdf.controller';
import type { EventualityQueueController } from '../../eventualities/controllers/eventuality-queue.controller';
import type { NursingOrdersController } from '../../nursing/controllers/nursing-orders.controller';
import type { NursingVitalSignsController } from '../../nursing/controllers/nursing-vital-signs.controller';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { defineControllerCatalog, type AuditCatalogEntries } from './audit-catalog.types';

const M = AUDIT_MODULES;

export const DOCTORS_NURSING_PDF_AUDIT_CATALOG: AuditCatalogEntries = [
  ...defineControllerCatalog<EventualityPdfController>('EventualityPdfController', {
    downloadVoucherPdf: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_DOWNLOAD_VOUCHER_PDF',
      label: 'Descargó comprobante PDF de eventualidad',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    downloadMedicalReportPdf: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_DOWNLOAD_REPORT_PDF',
      label: 'Descargó informe médico PDF',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    downloadPrescriptionPdf: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_DOWNLOAD_PRESCRIPTION_PDF',
      label: 'Descargó récipe médico PDF',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
    downloadServiceOrdersPdf: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_DOWNLOAD_ORDERS_PDF',
      label: 'Descargó órdenes de servicio PDF',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
  }),
  ...defineControllerCatalog<DoctorsController>('DoctorsController', {
    updateMyProfile: {
      module: M.DOCTORS,
      action: 'DOCTOR_UPDATE_MY_PROFILE',
      label: 'Actualizó su perfil médico',
      entityType: 'Doctor',
      isClinical: true,
    },
    uploadMySignature: {
      module: M.DOCTORS,
      action: 'DOCTOR_UPLOAD_MY_SIGNATURE',
      label: 'Actualizó su firma digital médica',
      entityType: 'Doctor',
      isClinical: true,
    },
    updateDoctorScheduleConfig: {
      module: M.DOCTORS,
      action: 'DOCTOR_UPDATE_SCHEDULE',
      label: 'Configuró agenda de médico',
      entityType: 'Doctor',
      entityIdParam: 'id',
      isClinical: true,
    },
    create: {
      module: M.DOCTORS,
      action: 'DOCTOR_CREATE',
      label: 'Registró médico',
      entityType: 'Doctor',
      isClinical: true,
    },
    update: {
      module: M.DOCTORS,
      action: 'DOCTOR_UPDATE',
      label: 'Actualizó médico',
      entityType: 'Doctor',
      entityIdParam: 'id',
      isClinical: true,
    },
    uploadDoctorSignature: {
      module: M.DOCTORS,
      action: 'DOCTOR_UPLOAD_SIGNATURE',
      label: 'Actualizó firma digital de médico',
      entityType: 'Doctor',
      entityIdParam: 'id',
      isClinical: true,
    },
  }),
  ...defineControllerCatalog<NursingOrdersController>('NursingOrdersController', {
    downloadOrderPdf: {
      module: M.NURSING,
      action: 'NURSING_DOWNLOAD_ORDER_PDF',
      label: 'Descargó PDF de orden de enfermería',
      entityType: 'NursingOrder',
      entityIdParam: 'id',
      isClinical: true,
    },
    createOrder: {
      module: M.NURSING,
      action: 'NURSING_CREATE_ORDER',
      label: 'Creó orden de enfermería',
      entityType: 'NursingOrder',
      isClinical: true,
    },
    startOrder: {
      module: M.NURSING,
      action: 'NURSING_START_ORDER',
      label: 'Inició aplicación de orden de enfermería',
      entityType: 'NursingOrder',
      entityIdParam: 'id',
      isClinical: true,
    },
    executeOrder: {
      module: M.NURSING,
      action: 'NURSING_EXECUTE_ORDER',
      label: 'Ejecutó orden de enfermería',
      entityType: 'NursingOrder',
      entityIdParam: 'id',
      isClinical: true,
    },
    cancelOrder: {
      module: M.NURSING,
      action: 'NURSING_CANCEL_ORDER',
      label: 'Canceló orden de enfermería',
      entityType: 'NursingOrder',
      entityIdParam: 'id',
      isClinical: true,
    },
  }),
  ...defineControllerCatalog<NursingVitalSignsController>('NursingVitalSignsController', {
    create: {
      module: M.NURSING,
      action: 'NURSING_RECORD_VITAL_SIGNS',
      label: 'Registró signos vitales de paciente APS',
      entityType: 'EventualityVitalSigns',
      isClinical: true,
    },
  }),
  ...defineControllerCatalog<EventualityCancellationController>(
    'EventualityCancellationController',
    {
      cancelEventuality: {
        module: M.EVENTUALITIES,
        action: 'EVENTUALITY_CANCEL',
        label: 'Anuló eventualidad',
        entityType: 'Eventuality',
        entityIdParam: 'id',
        isClinical: true,
      },
    },
  ),
  ...defineControllerCatalog<EventualityInterconsultationController>(
    'EventualityInterconsultationController',
    {
      startInterconsultation: {
        module: M.EVENTUALITIES,
        action: 'INTERCONSULTATION_START',
        label: 'Inició atención de interconsulta',
        entityType: 'Interconsultation',
        entityIdParam: 'interconsultationId',
        isClinical: true,
      },
      saveInterconsultation: {
        module: M.EVENTUALITIES,
        action: 'INTERCONSULTATION_SAVE',
        label: 'Guardó informe de interconsulta',
        entityType: 'Eventuality',
        entityIdParam: 'id',
        isClinical: true,
      },
    },
  ),
  ...defineControllerCatalog<EventualityQueueController>('EventualityQueueController', {
    postponeQueuePatient: {
      module: M.EVENTUALITIES,
      action: 'EVENTUALITY_POSTPONE_QUEUE',
      label: 'Pospuso turno de paciente en cola APS',
      entityType: 'Eventuality',
      entityIdParam: 'id',
      isClinical: true,
    },
  }),
];
