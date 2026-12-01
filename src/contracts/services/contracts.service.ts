import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { PaginatedResult } from '../../common/interfaces/paginated-result.interface';
import { Person, TypeIdentityCard } from '../../persons/entities/person.entity';
import {
  ContractVerificationResult,
  PersonVerificationResult,
  UnifiedVerificationResult,
} from '../interfaces/person-verification.interface';
import { BulkUpdateBeneficiariesDto } from '../dto/bulk-update-beneficiaries.dto';
import { CreateBeneficiaryDto } from '../dto/create-beneficiary.dto';
import { CreateContractFullDto } from '../dto/create-contract-full.dto';
import { FindContractDto } from '../dto/find-contract.dto';
import { FindRenewalsDto } from '../dto/find-renewals.dto';
import { ActivateContractDto } from '../dto/activate-contract.dto';
import { InactivateContractDto } from '../dto/inactivate-contract.dto';
import { SuspendContractDto } from '../dto/suspend-contract.dto';
import { SetBillingOwnerDto } from '../dto/set-billing-owner.dto';
import { SetContractTitularDto } from '../dto/set-contract-titular.dto';
import { UpdateBeneficiaryDto } from '../dto/update-beneficiary.dto';
import { UpdateContractDto } from '../dto/update-contract.dto';
import { RenewContractDto } from '../dto/renew-contract.dto';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { ContractPerson } from '../entities/contract-person.entity';
import { Contract } from '../entities/contract.entity';
import { RenewalsResult } from '../interfaces/renewals-result.interface';
import {
  AffiliationStatsMode,
  AffiliationStatsResult,
} from '../interfaces/affiliation-stats.interface';
import {
  PipelineCounts,
  PipelineStatsResult,
  PipelineTotals,
} from '../interfaces/pipeline-stats.interface';
import { ContractQueryRepository } from '../repositories/contract-query.repository';
import { ContractAffiliationService } from './contract-affiliation.service';
import { ContractCreationService } from './contract-creation.service';
import { ContractLifecycleService } from './contract-lifecycle.service';
import { ContractPdfService } from './contract-pdf.service';
import { ContractReactivationService } from './contract-reactivation.service';
import { ContractStatisticsService } from './contract-statistics.service';
import { ContractSuspensionService } from './contract-suspension.service';
import { HealthExclusionsService } from './health-exclusions.service';
import { ContractAttachmentService } from './contract-attachment.service';
import {
  EvaluateHealthExclusionsDto,
  HealthExclusionEvaluationResult,
} from '../dto/evaluate-health-exclusions.dto';
import { ContractVerificationService } from './contract-verification.service';

export type { PipelineTotals, PipelineCounts, PipelineStatsResult, AffiliationStatsResult };

/**
 * Public Facade for the Contracts module.
 *
 * Preserves 100% backward compatibility for all consumers (controllers, crons, PersonsService)
 * while delegating internally to specialized, single-responsibility domain services:
 * - `ContractCreationService`    → Contract creation & affiliate onboarding
 * - `ContractLifecycleService`   → Activation, inactivation, updates & soft-deletes
 * - `ContractReactivationService`→ Cooldown tracking, reactivation eligibility & exception override
 * - `ContractAffiliationService` → Beneficiaries, titular toggling, billing owners & recalculations
 * - `ContractVerificationService`→ Person, contract & unified identity verification
 * - `ContractPdfService`         → Template formatting, PDF generation & S3 storage
 * - `ContractStatisticsService`  → Pipeline classification & affiliation period analytics
 * - `ContractQueryRepository`    → Query building, pagination & stage filters
 * - `HealthExclusionsService`   → Pre-evaluation & health exclusions persistence
 */
@Injectable()
export class ContractsService {
  constructor(
    private readonly creationService: ContractCreationService,
    private readonly lifecycleService: ContractLifecycleService,
    private readonly reactivationService: ContractReactivationService,
    private readonly affiliationService: ContractAffiliationService,
    private readonly verificationService: ContractVerificationService,
    private readonly pdfService: ContractPdfService,
    private readonly statisticsService: ContractStatisticsService,
    private readonly queryRepository: ContractQueryRepository,
    private readonly healthExclusionsService: HealthExclusionsService,
    private readonly attachmentService: ContractAttachmentService,
    private readonly suspensionService: ContractSuspensionService,
  ) {}

  // ── 1. Creation ────────────────────────────────────────────────────────────
  async createFull(dto: CreateContractFullDto): Promise<Contract> {
    return this.creationService.createFull(dto);
  }

  async evaluateHealthExclusions(
    dto: EvaluateHealthExclusionsDto,
  ): Promise<HealthExclusionEvaluationResult> {
    return this.healthExclusionsService.evaluateHealthExclusions(dto);
  }

  // ── 2. Queries & Search ───────────────────────────────────────────────────
  async findAll(query: FindContractDto): Promise<PaginatedResult<Contract>> {
    return this.queryRepository.findAllPaginated(query);
  }

  async findRenewals(dto: FindRenewalsDto, userAdvisorId?: string): Promise<RenewalsResult> {
    return this.queryRepository.findRenewalsPaginated(dto, userAdvisorId);
  }

  async findOne(id: string): Promise<Contract> {
    return this.lifecycleService.findOne(id);
  }

  async findByCode(code: string): Promise<Contract | null> {
    return this.lifecycleService.findByCode(code);
  }

  // ── 3. Lifecycle & Updates ────────────────────────────────────────────────
  async update(id: string, updateContractDto: UpdateContractDto): Promise<Contract> {
    return this.lifecycleService.update(id, updateContractDto);
  }

  async remove(id: string): Promise<void> {
    return this.lifecycleService.remove(id);
  }

  async inactivate(contractId: string, dto: InactivateContractDto): Promise<Contract> {
    return this.lifecycleService.inactivate(contractId, dto);
  }

  async suspend(contractId: string, dto?: SuspendContractDto): Promise<Contract> {
    return this.suspensionService.suspendManual(contractId, dto?.reason);
  }

  async renew(contractId: string, dto: RenewContractDto): Promise<Contract> {
    return this.lifecycleService.renew(contractId, dto);
  }

  async activate(
    contractId: string,
    dto?: ActivateContractDto,
    user?: JwtPayload,
  ): Promise<Contract> {
    return this.lifecycleService.activate(contractId, dto, user);
  }

  async syncReactivationEligibility(
    contractId: string,
    manager?: EntityManager,
  ): Promise<Date | null> {
    return this.reactivationService.syncReactivationEligibility(contractId, manager);
  }

  async setAdvisor(contractId: string, advisorId: string | null): Promise<void> {
    return this.lifecycleService.setAdvisor(contractId, advisorId);
  }

  // ── 4. Affiliations & Beneficiaries ───────────────────────────────────────
  async addBeneficiary(contractId: string, dto: CreateBeneficiaryDto): Promise<Person> {
    return this.affiliationService.addBeneficiary(contractId, dto);
  }

  async updateBeneficiary(
    contractId: string,
    contractPersonId: string,
    dto: UpdateBeneficiaryDto,
  ): Promise<ContractPerson> {
    return this.affiliationService.updateBeneficiary(contractId, contractPersonId, dto);
  }

  async bulkUpdateBeneficiaries(
    contractId: string,
    dto: BulkUpdateBeneficiariesDto,
  ): Promise<ContractPerson[]> {
    return this.affiliationService.bulkUpdateBeneficiaries(contractId, dto);
  }

  async removeAffiliate(contractPersonId: string, contractId?: string): Promise<void> {
    return this.affiliationService.removeAffiliate(contractPersonId, contractId);
  }

  async setContractTitular(contractId: string, dto: SetContractTitularDto): Promise<void> {
    return this.affiliationService.setContractTitular(contractId, dto);
  }

  async setBillingOwner(contractId: string, dto: SetBillingOwnerDto): Promise<void> {
    return this.affiliationService.setBillingOwner(contractId, dto);
  }

  async recalculateMonthlyAmount(contractId: string, manager?: EntityManager): Promise<void> {
    return this.affiliationService.recalculateMonthlyAmount(contractId, manager);
  }

  // ── 5. Documents & PDF ────────────────────────────────────────────────────
  async generateContractPdfBuffer(contractId: string): Promise<Buffer | null> {
    return this.pdfService.generateContractPdfBuffer(contractId);
  }

  async generateAndUploadContractPdf(contractId: string): Promise<string | null> {
    return this.pdfService.generateAndUploadContractPdf(contractId);
  }

  // ── 6. Statistics & Analytics ─────────────────────────────────────────────
  async getPipelineStats(
    advisorId?: string,
    month?: string | number,
    year?: string | number,
  ): Promise<PipelineStatsResult> {
    return this.statisticsService.getPipelineStats(advisorId, month, year);
  }

  async getAffiliationStats(
    month: number,
    year: number,
    mode: AffiliationStatsMode = 'billing',
  ): Promise<AffiliationStatsResult> {
    return this.statisticsService.getAffiliationStats(month, year, mode);
  }

  // ── 7. Verification ───────────────────────────────────────────────────────
  async verifyPersonAffiliation(
    typeIdentityCard: TypeIdentityCard,
    identityCard: string,
  ): Promise<PersonVerificationResult> {
    return this.verificationService.verifyPersonAffiliation(typeIdentityCard, identityCard);
  }

  async verifyContractByCode(code: string): Promise<ContractVerificationResult> {
    return this.verificationService.verifyContractByCode(code);
  }

  async verifyUnified(query: string): Promise<UnifiedVerificationResult> {
    return this.verificationService.verifyUnified(query);
  }

  // ── 8. Attachments ─────────────────────────────────────────────────────────
  async uploadAttachment(file: Express.Multer.File): Promise<{ url: string }> {
    return this.attachmentService.uploadAttachment(file);
  }

  async addAttachment(
    contractId: string,
    file: Express.Multer.File,
  ): Promise<{ url: string; attachments: string[] }> {
    return this.attachmentService.addAttachment(contractId, file);
  }
}
