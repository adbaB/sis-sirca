import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { MetaWhatsappService } from '../../chatbot/services/meta-whatsapp.service';
import { registerPostCommitHook, resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../contracts/entities/contract.entity';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { PlanService } from '../../plans/entities/plan-service.entity';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { CreateHospitalizationDto } from '../dto/create-hospitalization.dto';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
} from '../entities/eventuality-service-request.entity';
import { HospitalizationEligibilityWarning } from '../helpers/eventuality-hospitalization.helper';
import { sendHospitalizationRequestAlert } from '../helpers/eventuality-hospitalization-notifier.helper';
import { applyFixedChargesInTx } from '../helpers/eventuality-fixed-charges-tx.helper';
import {
  evaluateServiceEligibility,
  formatEligibilityRejectionMessage,
} from '../helpers/service-eligibility.helper';

export type HospitalizationRequestResult = Eventuality & {
  eligibilityWarnings?: HospitalizationEligibilityWarning[];
};

@Injectable()
export class EventualityHospitalizationService {
  private readonly logger = new Logger(EventualityHospitalizationService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly coveragePeriodService: CoveragePeriodService,
    private readonly systemSettingsService: SystemSettingsService,
    private readonly metaWhatsappService: MetaWhatsappService,
  ) {}

  /**
   * Registra una Solicitud de Hospitalización en PENDING_APPROVAL con advertencias
   * de elegibilidad no bloqueantes y notificación interactiva post-commit por WhatsApp.
   */
  @Transactional()
  async requestHospitalization(
    dto: CreateHospitalizationDto,
  ): Promise<HospitalizationRequestResult> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const cp = await this.loadAndValidateAffiliation(em, dto);
    const period = await this.coveragePeriodService.getOrCreateActivePeriod(cp.id, em);
    if (Number(period.remainingCoverage) <= 0) {
      throw new InvalidDomainOperationException(
        'El afiliado no posee cobertura disponible en su período anual vigente ($0.00 restante).',
      );
    }

    const eligibilityWarnings = await this.evaluateNonBlockingWarnings(
      em,
      cp,
      dto.medicalServiceId,
    );
    const saved = await this.saveHospitalizationEventuality(em, cp, period.id, dto);
    await applyFixedChargesInTx(em, {
      eventuality: saved,
      coveragePeriodService: this.coveragePeriodService,
      lockCoverage: false,
    });
    await this.convertLinkedServiceRequests(em, saved.id, dto.serviceRequestIds);

    registerPostCommitHook(() =>
      sendHospitalizationRequestAlert(
        this.systemSettingsService,
        this.metaWhatsappService,
        this.logger,
        {
          eventuality: saved,
          patientName: cp.person.name,
          remainingCoverage: Number(period.remainingCoverage || 0),
          admissionReason: dto.admissionReason,
        },
      ),
    );

    return Object.assign(saved, {
      person: cp.person,
      contractPerson: cp,
      coveragePeriod: period,
      eligibilityWarnings,
    });
  }

  private async saveHospitalizationEventuality(
    em: EntityManager,
    cp: ContractPerson,
    coveragePeriodId: string,
    dto: CreateHospitalizationDto,
  ): Promise<Eventuality> {
    const effectivePlan = cp.plan ?? cp.person?.plan;
    const appliedFactor = effectivePlan?.profitFactor
      ? Number(effectivePlan.profitFactor)
      : await this.systemSettingsService.getNumeric('DEFAULT_SERVICE_PRICE_FACTOR', 2.0);
    const notes = dto.notes
      ? `[Ingreso Hospitalario]: ${dto.admissionReason}. ${dto.notes}`
      : `[Ingreso Hospitalario]: ${dto.admissionReason}`;

    const repo = em.getRepository(Eventuality);
    return repo.save(
      repo.create({
        claimNumber: null,
        type: EventualityType.HOSPITALIZATION,
        status: EventualityStatus.PENDING_APPROVAL,
        requiresApproval: true,
        personId: cp.person.id,
        contractPersonId: cp.id,
        coveragePeriodId,
        clinicName: dto.clinicName,
        admissionDate: dto.admissionDate ? new Date(dto.admissionDate) : new Date(),
        appliedFactor,
        reservedCoverageAmount: 0.0,
        totalCost: 0.0,
        totalCoverageDeducted: 0.0,
        notes,
        parentEventualityId: dto.parentEventualityId ?? null,
        doctorId: dto.doctorId ?? null,
        medicalServiceId: dto.medicalServiceId ?? null,
      }),
    );
  }

  private async loadAndValidateAffiliation(em: EntityManager, dto: CreateHospitalizationDto) {
    const cp = await em.getRepository(ContractPerson).findOne({
      where: { id: dto.contractPersonId },
      relations: { contract: true, plan: true, person: true },
    });
    if (!cp) throw new EntityNotFoundException('Afiliación contractual', dto.contractPersonId);
    if (cp.person?.id !== dto.personId) {
      throw new InvalidDomainOperationException(
        'La afiliación contractual no corresponde a la persona indicada.',
      );
    }
    const contract = cp.contract;
    if (!contract || contract.status !== ContractStatus.ACTIVE) {
      throw new InvalidDomainOperationException(
        'El contrato no se encuentra activo. No se pueden aperturar solicitudes de hospitalización.',
      );
    }
    const now = new Date();
    if (contract.startDate && new Date(contract.startDate) > now) {
      throw new InvalidDomainOperationException(
        `El contrato aún no ha iniciado su vigencia (inicio: ${contract.startDate}).`,
      );
    }
    if (contract.expirationDate && new Date(contract.expirationDate) < now) {
      throw new InvalidDomainOperationException(
        `El contrato ha expirado su vigencia anual (vencimiento: ${contract.expirationDate}). Requiere renovación.`,
      );
    }
    return cp;
  }

  private async evaluateNonBlockingWarnings(
    em: EntityManager,
    cp: ContractPerson,
    medicalServiceId?: string,
  ): Promise<HospitalizationEligibilityWarning[]> {
    const warnings: HospitalizationEligibilityWarning[] = [];
    const now = new Date();
    if (cp.contract?.reactivationEligibleAt && new Date(cp.contract.reactivationEligibleAt) > now) {
      const dateStr = new Date(cp.contract.reactivationEligibleAt).toISOString().slice(0, 10);
      warnings.push({
        code: 'REACTIVATION_WAITING_PERIOD',
        message: `El contrato se encuentra en ventana de carencia por reactivación hasta ${dateStr}.`,
      });
    }

    const exclusions =
      (await em.getRepository(ContractPersonExclusion).find({
        where: { contractPersonId: cp.id },
      })) ?? [];

    const effectivePlan = cp.plan ?? cp.person?.plan;
    if (medicalServiceId && effectivePlan?.id) {
      await this.evaluateRequestedServiceWarning(
        em,
        cp,
        effectivePlan,
        medicalServiceId,
        exclusions,
        warnings,
        now,
      );
    } else if (exclusions.length > 0) {
      warnings.push({
        code: 'EXCLUSION',
        message: `El afiliado posee ${exclusions.length} exclusión(es) médica(s) registrada(s) en su póliza.`,
      });
    }
    return warnings;
  }

  private async evaluateRequestedServiceWarning(
    em: EntityManager,
    cp: ContractPerson,
    effectivePlan: { id: string; name?: string },
    medicalServiceId: string,
    exclusions: readonly ContractPersonExclusion[],
    warnings: HospitalizationEligibilityWarning[],
    now: Date,
  ): Promise<void> {
    const [medicalService, planService] = await Promise.all([
      em.getRepository(MedicalService).findOne({ where: { id: medicalServiceId } }),
      em.getRepository(PlanService).findOne({
        where: { planId: effectivePlan.id, medicalServiceId },
      }),
    ]);
    if (!medicalService) return;
    const evalRes = evaluateServiceEligibility({
      medicalService,
      planName: effectivePlan.name || 'Plan asignado',
      planService,
      exclusions,
      affiliationDate: cp.affiliationDate ?? cp.contract?.affiliationDate ?? now,
      now,
    });
    if (evalRes.status !== 'COVERED') {
      const codeMap = {
        NOT_IN_PLAN: 'SERVICE_NOT_IN_PLAN',
        EXCLUDED: 'SERVICE_EXCLUDED',
        WAITING_PERIOD: 'SERVICE_WAITING_PERIOD',
      } as const;
      warnings.push({
        code: codeMap[evalRes.status],
        message: formatEligibilityRejectionMessage(evalRes),
      });
    }
  }

  private async convertLinkedServiceRequests(
    em: EntityManager,
    eventualityId: string,
    serviceRequestIds?: readonly string[],
  ): Promise<void> {
    if (!serviceRequestIds || serviceRequestIds.length === 0) return;
    const srRepo = em.getRepository(EventualityServiceRequest);
    const requests = await srRepo.findBy({ id: In([...serviceRequestIds]) });
    if (requests.length === 0) return;

    const convTime = new Date();
    for (const req of requests) {
      req.status = ServiceRequestStatus.CONVERTED;
      req.childEventualityId = eventualityId;
      req.convertedAt = convTime;
    }
    await srRepo.save(requests);
  }
}
