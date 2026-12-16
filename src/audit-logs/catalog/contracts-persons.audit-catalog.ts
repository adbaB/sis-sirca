import type { AdvisorsController } from '../../advisors/advisors.controller';
import type { ContractSuspensionController } from '../../contracts/controllers/contract-suspension.controller';
import type { ContractsController } from '../../contracts/controllers/contracts.controller';
import type { PersonsController } from '../../persons/controllers/persons.controller';
import type { PortfoliosController } from '../../portfolios/controllers/portfolios.controller';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { defineControllerCatalog, type AuditCatalogEntries } from './audit-catalog.types';

const M = AUDIT_MODULES;

export const CONTRACTS_PERSONS_AUDIT_CATALOG: AuditCatalogEntries = [
  ...defineControllerCatalog<ContractsController>('ContractsController', {
    create: {
      module: M.CONTRACTS,
      action: 'CONTRACT_CREATE',
      label: 'Creó contrato',
      entityType: 'Contract',
    },
    uploadAttachment: {
      module: M.CONTRACTS,
      action: 'CONTRACT_UPLOAD_TEMP_ATTACHMENT',
      label: 'Subió adjunto de contrato',
      entityType: 'Contract',
    },
    getContractPdf: {
      module: M.CONTRACTS,
      action: 'CONTRACT_DOWNLOAD_PDF',
      label: 'Descargó PDF de contrato',
      entityType: 'Contract',
      entityIdParam: 'id',
    },
    update: {
      module: M.CONTRACTS,
      action: 'CONTRACT_UPDATE',
      label: 'Actualizó contrato',
      entityType: 'Contract',
      entityIdParam: 'id',
    },
    remove: {
      module: M.CONTRACTS,
      action: 'CONTRACT_DELETE',
      label: 'Eliminó contrato',
      entityType: 'Contract',
      entityIdParam: 'id',
    },
    addAttachment: {
      module: M.CONTRACTS,
      action: 'CONTRACT_ADD_ATTACHMENT',
      label: 'Adjuntó documento a contrato',
      entityType: 'Contract',
      entityIdParam: 'id',
    },
    inactivate: {
      module: M.CONTRACTS,
      action: 'CONTRACT_INACTIVATE',
      label: 'Inactivó contrato',
      entityType: 'Contract',
      entityIdParam: 'id',
    },
    renew: {
      module: M.CONTRACTS,
      action: 'CONTRACT_RENEW',
      label: 'Renovó contrato',
      entityType: 'Contract',
      entityIdParam: 'id',
    },
    activate: {
      module: M.CONTRACTS,
      action: 'CONTRACT_ACTIVATE',
      label: 'Activó contrato',
      entityType: 'Contract',
      entityIdParam: 'id',
    },
    addBeneficiary: {
      module: M.CONTRACTS,
      action: 'CONTRACT_ADD_BENEFICIARY',
      label: 'Agregó afiliado al contrato',
      entityType: 'Contract',
      entityIdParam: 'contractId',
    },
    bulkUpdateBeneficiaries: {
      module: M.CONTRACTS,
      action: 'CONTRACT_BULK_UPDATE_BENEFICIARIES',
      label: 'Actualizó afiliados en lote',
      entityType: 'Contract',
      entityIdParam: 'contractId',
    },
    updateBeneficiary: {
      module: M.CONTRACTS,
      action: 'CONTRACT_UPDATE_BENEFICIARY',
      label: 'Actualizó datos de afiliado',
      entityType: 'Contract',
      entityIdParam: 'contractId',
    },
    setContractTitular: {
      module: M.CONTRACTS,
      action: 'CONTRACT_SET_TITULAR',
      label: 'Cambió titular del contrato',
      entityType: 'Contract',
      entityIdParam: 'contractId',
    },
    setBillingOwner: {
      module: M.CONTRACTS,
      action: 'CONTRACT_SET_BILLING_OWNER',
      label: 'Cambió responsable de pago',
      entityType: 'Contract',
      entityIdParam: 'contractId',
    },
    removeBeneficiary: {
      module: M.CONTRACTS,
      action: 'CONTRACT_REMOVE_BENEFICIARY',
      label: 'Retiró afiliado del contrato',
      entityType: 'Contract',
      entityIdParam: 'contractId',
    },
  }),
  ...defineControllerCatalog<ContractSuspensionController>('ContractSuspensionController', {
    suspend: {
      module: M.CONTRACTS,
      action: 'CONTRACT_SUSPEND',
      label: 'Suspendió contrato',
      entityType: 'Contract',
      entityIdParam: 'id',
    },
  }),
  ...defineControllerCatalog<PersonsController>('PersonsController', {
    create: {
      module: M.PERSONS,
      action: 'PERSON_CREATE',
      label: 'Registró persona',
      entityType: 'Person',
    },
    remove: {
      module: M.PERSONS,
      action: 'PERSON_DELETE',
      label: 'Eliminó persona',
      entityType: 'Person',
      entityIdParam: 'id',
    },
  }),
  ...defineControllerCatalog<AdvisorsController>('AdvisorsController', {
    create: {
      module: M.ADVISORS,
      action: 'ADVISOR_CREATE',
      label: 'Creó asesor comercial',
      entityType: 'Advisor',
    },
    update: {
      module: M.ADVISORS,
      action: 'ADVISOR_UPDATE',
      label: 'Actualizó asesor comercial',
      entityType: 'Advisor',
      entityIdParam: 'id',
    },
    remove: {
      module: M.ADVISORS,
      action: 'ADVISOR_DELETE',
      label: 'Eliminó asesor comercial',
      entityType: 'Advisor',
      entityIdParam: 'id',
    },
  }),
  ...defineControllerCatalog<PortfoliosController>('PortfoliosController', {
    create: {
      module: M.PORTFOLIOS,
      action: 'PORTFOLIO_CREATE',
      label: 'Creó cartera',
      entityType: 'Portfolio',
    },
    update: {
      module: M.PORTFOLIOS,
      action: 'PORTFOLIO_UPDATE',
      label: 'Actualizó cartera',
      entityType: 'Portfolio',
      entityIdParam: 'id',
    },
    remove: {
      module: M.PORTFOLIOS,
      action: 'PORTFOLIO_DELETE',
      label: 'Eliminó cartera',
      entityType: 'Portfolio',
      entityIdParam: 'id',
    },
  }),
];
