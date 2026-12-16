import type { MedicalServicesController } from '../../plans/controllers/medical-services.controller';
import type { PlansController } from '../../plans/controllers/plans.controller';
import type { ServiceCategoriesController } from '../../plans/controllers/service-categories.controller';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { defineControllerCatalog, type AuditCatalogEntries } from './audit-catalog.types';

const M = AUDIT_MODULES;

export const PLANS_SERVICES_AUDIT_CATALOG: AuditCatalogEntries = [
  ...defineControllerCatalog<PlansController>('PlansController', {
    create: {
      module: M.PLANS,
      action: 'PLAN_CREATE',
      label: 'Creó plan de salud',
      entityType: 'Plan',
    },
    downloadPdf: {
      module: M.PLANS,
      action: 'PLAN_DOWNLOAD_PDF',
      label: 'Descargó brochure PDF de plan',
      entityType: 'Plan',
      entityIdParam: 'id',
    },
    update: {
      module: M.PLANS,
      action: 'PLAN_UPDATE',
      label: 'Actualizó plan de salud',
      entityType: 'Plan',
      entityIdParam: 'id',
    },
    remove: {
      module: M.PLANS,
      action: 'PLAN_DELETE',
      label: 'Eliminó plan de salud',
      entityType: 'Plan',
      entityIdParam: 'id',
    },
    createServicesBatch: {
      module: M.PLANS,
      action: 'PLAN_SERVICES_BATCH_CREATE',
      label: 'Agregó servicios en lote al plan',
      entityType: 'Plan',
      entityIdParam: 'id',
    },
    createService: {
      module: M.PLANS,
      action: 'PLAN_SERVICE_CREATE',
      label: 'Agregó servicio al plan',
      entityType: 'Plan',
      entityIdParam: 'id',
    },
    updateService: {
      module: M.PLANS,
      action: 'PLAN_SERVICE_UPDATE',
      label: 'Actualizó servicio del plan',
      entityType: 'Plan',
      entityIdParam: 'id',
    },
    removeService: {
      module: M.PLANS,
      action: 'PLAN_SERVICE_DELETE',
      label: 'Eliminó servicio del plan',
      entityType: 'Plan',
      entityIdParam: 'id',
    },
    cloneServices: {
      module: M.PLANS,
      action: 'PLAN_CLONE_SERVICES',
      label: 'Clonó baremo de servicios hacia plan',
      entityType: 'Plan',
      entityIdParam: 'id',
    },
  }),
  ...defineControllerCatalog<MedicalServicesController>('MedicalServicesController', {
    create: {
      module: M.PLANS,
      action: 'MEDICAL_SERVICE_CREATE',
      label: 'Creó servicio médico en catálogo',
      entityType: 'MedicalService',
    },
    update: {
      module: M.PLANS,
      action: 'MEDICAL_SERVICE_UPDATE',
      label: 'Actualizó servicio médico',
      entityType: 'MedicalService',
      entityIdParam: 'id',
    },
    remove: {
      module: M.PLANS,
      action: 'MEDICAL_SERVICE_DELETE',
      label: 'Eliminó servicio médico',
      entityType: 'MedicalService',
      entityIdParam: 'id',
    },
  }),
  ...defineControllerCatalog<ServiceCategoriesController>('ServiceCategoriesController', {
    create: {
      module: M.PLANS,
      action: 'SERVICE_CATEGORY_CREATE',
      label: 'Creó categoría de servicios',
      entityType: 'ServiceCategory',
    },
    update: {
      module: M.PLANS,
      action: 'SERVICE_CATEGORY_UPDATE',
      label: 'Actualizó categoría de servicios',
      entityType: 'ServiceCategory',
      entityIdParam: 'id',
    },
    remove: {
      module: M.PLANS,
      action: 'SERVICE_CATEGORY_DELETE',
      label: 'Eliminó categoría de servicios',
      entityType: 'ServiceCategory',
      entityIdParam: 'id',
    },
  }),
];
