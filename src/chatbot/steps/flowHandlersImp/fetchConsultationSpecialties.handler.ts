import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  ContractCoveragePeriod,
  CoveragePeriodStatus,
} from '../../../contracts/entities/contract-coverage-period.entity';
import { ContractPerson, PersonRole } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { Person, TypeIdentityCard } from '../../../persons/entities/person.entity';
import {
  buildIdentificationErrorResponse,
  filterEligibleConsultationAffiliates,
  isContractInReactivationGrace,
} from '../../helpers/consultation-flow.helper';
import type {
  FetchConsultationSpecialtiesData,
  FlowDecryptedPayload,
  FlowResponse,
} from '../../interfaces/flow.interface';
import { ConsultationEligibilityResolverService } from '../../services/consultation-eligibility-resolver.service';
import { FlowActionHandler } from '../flow-handler.interface';

@Injectable()
export class FetchConsultationSpecialtiesHandler implements FlowActionHandler {
  constructor(
    @InjectRepository(ContractPerson) private readonly cpRepo: Repository<ContractPerson>,
    @InjectRepository(Person) private readonly personRepo: Repository<Person>,
    @InjectRepository(ContractCoveragePeriod)
    private readonly periodRepo: Repository<ContractCoveragePeriod>,
    private readonly eligibilityResolver: ConsultationEligibilityResolverService,
  ) {}

  canHandle(payload: FlowDecryptedPayload): boolean {
    const a = payload.data?.action;
    return (
      a === 'fetch_consultation_specialties' ||
      (!a && payload.screen === 'SCREEN_CONSULTATION_BENEFICIARY')
    );
  }

  async handle(data: Record<string, unknown>): Promise<FlowResponse> {
    const { contract_person_id, doc_type, doc_number } =
      data as unknown as FetchConsultationSpecialtiesData;

    const cp = await this.cpRepo.findOne({
      where: { id: contract_person_id },
      relations: { contract: true, plan: true, person: { plan: true } },
    });

    if (!cp || cp.contract?.status !== ContractStatus.ACTIVE) {
      return this.errOrRedirect(
        'El afiliado seleccionado no pertenece a un contrato activo.',
        doc_type,
        doc_number,
      );
    }

    const grace = isContractInReactivationGrace(cp.contract);
    if (grace.inGrace) {
      return this.errOrRedirect(
        `Tu contrato está en período de carencia de 7 días hasta el ${grace.eligibleDateLabel}.`,
        doc_type,
        doc_number,
      );
    }

    const next = await this.eligibilityResolver.buildAffiliateNextScreen(cp);
    if (next.status === 'BLOCKED') {
      return this.errOrRedirect(next.message, doc_type, doc_number);
    }
    return next.response;
  }

  private async errOrRedirect(
    errorText: string,
    docType?: string,
    docNumber?: string,
  ): Promise<FlowResponse> {
    if (!docType || !docNumber) {
      return buildIdentificationErrorResponse('No fue posible continuar', errorText);
    }

    const person = await this.personRepo.findOne({
      where: {
        typeIdentityCard: docType.trim().toUpperCase() as TypeIdentityCard,
        identityCard: docNumber.trim(),
      },
      relations: { contractPersons: { contract: true, person: { plan: true }, plan: true } },
    });
    const ownCps = person?.contractPersons ?? [];
    const titularIds = ownCps
      .filter((c) => (c.role === PersonRole.TITULAR || c.isBillingOwner) && c.contract?.id)
      .map((c) => c.contract.id);
    const familyCps = titularIds.length
      ? await this.cpRepo.find({
          where: { contract: { id: In(titularIds) } },
          relations: { contract: true, person: { plan: true }, plan: true },
        })
      : [];
    const allCps = Array.from(new Map([...ownCps, ...familyCps].map((c) => [c.id, c])).values());
    const activeCps = allCps.filter(
      (c) =>
        c.contract?.status === ContractStatus.ACTIVE &&
        !isContractInReactivationGrace(c.contract).inGrace,
    );
    if (activeCps.length === 0) {
      return buildIdentificationErrorResponse('Contrato no disponible', errorText);
    }

    const periods = await this.periodRepo.find({
      where: {
        contractPersonId: In(activeCps.map((c) => c.id)),
        status: CoveragePeriodStatus.ACTIVE,
      },
    });
    const eligibleCps = filterEligibleConsultationAffiliates(activeCps, periods);
    if (eligibleCps.length === 0) {
      return buildIdentificationErrorResponse('Cobertura no disponible', errorText);
    }

    return {
      screen: 'SCREEN_CONSULTATION_BENEFICIARY',
      data: {
        affiliates: eligibleCps.map((c) => ({
          id: c.id,
          title: (c.person?.name || 'Afiliado').slice(0, 30),
          description: `${c.role === PersonRole.TITULAR ? 'Titular' : 'Afiliado'} • ${c.plan?.name ?? c.person?.plan?.name ?? 'Plan SIRCA'}`,
        })),
        has_error: true,
        error_text: errorText,
        doc_type: docType,
        doc_number: docNumber,
      },
    };
  }
}
