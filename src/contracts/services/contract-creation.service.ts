import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { InvoiceService } from '../../billing/invoices/services/invoice.service';
import {
  getContextSafe,
  registerPostCommitHook,
  resolveQueryRunner,
} from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { normalizeDateOnly } from '../../common/utils/date.util';
import { TypeIdentityCard } from '../../persons/entities/person.entity';
import { PlansService } from '../../plans/services/plans.service';
import { CreateContractFullDto } from '../dto/create-contract-full.dto';
import { PersonRole } from '../entities/contract-person.entity';
import { Contract } from '../entities/contract.entity';
import { ContractType } from '../enums/contract-type.enum';
import { persistContractAffiliates } from '../helpers/contract-affiliate-persistence.helper';
import { generateContractCode } from '../helpers/contract-code-generator.helper';
import {
  calculateContractExpirationDate,
  calculateContractStartDate,
} from '../helpers/contract-date-formatter.helper';
import { validateContractAffiliates } from '../helpers/contract-validator.helper';
import {
  isBillingExemptContract,
  resolveInternalContractFinancialDefaults,
} from '../helpers/staff-contract.helper';
import { ContractAffiliationService } from './contract-affiliation.service';
import { ContractPdfService } from './contract-pdf.service';
import { HealthExclusionsService } from './health-exclusions.service';

@Injectable()
export class ContractCreationService {
  private readonly logger = new Logger(ContractCreationService.name);

  constructor(
    @InjectRepository(Contract)
    private readonly contractsRepository: Repository<Contract>,
    private readonly dataSource: DataSource,
    private readonly invoiceService: InvoiceService,
    private readonly plansService: PlansService,
    private readonly affiliationService: ContractAffiliationService,
    private readonly contractPdfService: ContractPdfService,
    private readonly healthExclusionsService: HealthExclusionsService,
  ) {}

  /**
   * Creates a full contract with all affiliated persons in a single atomic transaction.
   * Dispatches initial invoice generation and PDF upload asynchronously after commit.
   */
  @Transactional()
  async createFull(dto: CreateContractFullDto): Promise<Contract> {
    const { advisorId, portfolioId, affiliates } = dto;
    const isInternalStaff = dto.isInternalStaff === true;
    const internalDefaults = isInternalStaff ? resolveInternalContractFinancialDefaults() : null;

    const primaryTitular =
      affiliates.find((a) => a.role === PersonRole.TITULAR) ??
      affiliates.find((a) => a.isBillingOwner === true);
    const isJuridicalTitular =
      primaryTitular?.typeIdentityCard === TypeIdentityCard.J ||
      primaryTitular?.typeIdentityCard === TypeIdentityCard.G;

    if (dto.contractType === ContractType.INDIVIDUAL && isJuridicalTitular) {
      throw new BadRequestException(
        'Un contrato con titular jurídico (RIF J/G) debe registrarse como contrato corporativo (CORPORATE).',
      );
    }

    const resolvedContractType =
      dto.contractType ?? (isJuridicalTitular ? ContractType.CORPORATE : ContractType.INDIVIDUAL);

    validateContractAffiliates(affiliates, resolvedContractType);

    const hasBillingOwner = affiliates.filter((a) => a.isBillingOwner === true).length === 1;
    const qr = resolveQueryRunner(undefined, this.dataSource);
    const manager = qr.manager;
    const contractRepo = manager.getRepository(Contract);

    const { generatedCode, advisor } = await generateContractCode(manager, advisorId);
    const { cleanAffiliationDate, effectiveStartDate, effectiveExpirationDate } =
      this.resolveContractDates(dto);

    const contract = contractRepo.create({
      legacyCode: dto.legacyCode,
      contractType: resolvedContractType,
      retentionPercentage: internalDefaults
        ? internalDefaults.retentionPercentage
        : dto.retentionPercentage,
      advisorCommission: internalDefaults
        ? internalDefaults.advisorCommission
        : dto.advisorCommission,
      excludeFromNextBilling: dto.excludeFromNextBilling,
      cutoffDay: dto.cutoffDay,
      attachments: dto.attachments,
      isInternalStaff,
      ...(internalDefaults ? { monthlyAmount: internalDefaults.monthlyAmount } : {}),
      affiliationDate: cleanAffiliationDate as unknown as Date,
      startDate: effectiveStartDate ? (effectiveStartDate as unknown as Date) : undefined,
      expirationDate: effectiveExpirationDate
        ? (effectiveExpirationDate as unknown as Date)
        : undefined,
      code: generatedCode,
      advisor,
      ...(portfolioId ? { portfolio: { id: portfolioId } } : {}),
    });
    const savedContract = await contractRepo.save(contract);

    await persistContractAffiliates({
      manager,
      savedContract,
      affiliates,
      resolvedContractType,
      cleanAffiliationDate,
      hasBillingOwner,
      plansService: this.plansService,
      healthExclusionsService: this.healthExclusionsService,
    });

    await this.affiliationService.recalculateMonthlyAmount(savedContract.id, manager);

    const fullContract = (await contractRepo.findOne({
      where: { id: savedContract.id },
      relations: [
        'contractPersons',
        'contractPersons.plan',
        'contractPersons.person',
        'contractPersons.person.plan',
        'contractPersons.exclusions',
        'contractPersons.exclusions.medicalService',
        'contractPersons.exclusions.serviceCategory',
        'advisor',
        'portfolio',
      ],
    })) as Contract;

    const postCommitTasks = async () => {
      if (!isBillingExemptContract(savedContract)) {
        try {
          await this.invoiceService.generateInvoiceForContract(savedContract.id, undefined, true);
          this.logger.log(`Invoice generated for contract ${savedContract.code}`);
        } catch (invoiceError) {
          const msg = invoiceError instanceof Error ? invoiceError.message : String(invoiceError);
          this.logger.error(
            `Failed to generate invoice for contract ${savedContract.code}: ${msg}`,
          );
        }
      }

      this.contractPdfService.generateAndUploadContractPdf(savedContract.id).catch((pdfError) => {
        const msg = pdfError instanceof Error ? pdfError.message : String(pdfError);
        this.logger.error(
          `Failed to generate or upload PDF for contract ${savedContract.code}: ${msg}`,
        );
      });
    };

    if (getContextSafe()) {
      registerPostCommitHook(postCommitTasks);
    } else {
      void postCommitTasks();
    }

    return fullContract;
  }

  private resolveContractDates(dto: CreateContractFullDto): {
    cleanAffiliationDate: string;
    effectiveStartDate: string;
    effectiveExpirationDate: string;
  } {
    const cleanStartDate = normalizeDateOnly(dto.startDate);
    const cleanAffiliationDate = normalizeDateOnly(dto.affiliationDate);
    if (!cleanAffiliationDate) {
      throw new BadRequestException('La fecha de afiliación es inválida.');
    }
    if (dto.startDate && !cleanStartDate) {
      throw new BadRequestException('La fecha de inicio es inválida.');
    }
    const effectiveStartDate = cleanStartDate || calculateContractStartDate(cleanAffiliationDate);

    let effectiveExpirationDate: string;
    if (dto.expirationDate) {
      const cleanExpirationDate = normalizeDateOnly(dto.expirationDate);
      if (!cleanExpirationDate) {
        throw new BadRequestException('La fecha de vencimiento es inválida.');
      }
      effectiveExpirationDate = cleanExpirationDate;
    } else {
      effectiveExpirationDate = calculateContractExpirationDate(effectiveStartDate);
    }

    if (effectiveExpirationDate < effectiveStartDate) {
      throw new BadRequestException(
        'La fecha de vencimiento no puede ser anterior a la fecha de inicio.',
      );
    }

    return { cleanAffiliationDate, effectiveStartDate, effectiveExpirationDate };
  }
}
