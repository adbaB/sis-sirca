import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  ContractCoveragePeriod,
  CoveragePeriodStatus,
} from '../../../contracts/entities/contract-coverage-period.entity';
import { ContractPerson, PersonRole } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import { Person, TypeIdentityCard } from '../../../persons/entities/person.entity';
import {
  buildIdentificationErrorResponse,
  filterEligibleConsultationAffiliates,
  isContractInReactivationGrace,
  mapAffiliateFlowOption,
} from '../../helpers/consultation-flow.helper';
import type {
  FetchConsultationAffiliatesData,
  FlowDecryptedPayload,
  FlowResponse,
} from '../../interfaces/flow.interface';
import { ConsultationEligibilityResolverService } from '../../services/consultation-eligibility-resolver.service';
import { FlowActionHandler } from '../flow-handler.interface';

@Injectable()
export class FetchConsultationAffiliatesHandler implements FlowActionHandler {
  constructor(
    @InjectRepository(Person) private readonly personRepo: Repository<Person>,
    @InjectRepository(ContractPerson) private readonly cpRepo: Repository<ContractPerson>,
    @InjectRepository(ContractCoveragePeriod)
    private readonly periodRepo: Repository<ContractCoveragePeriod>,
    @Inject(forwardRef(() => ConsultationFairnessService))
    private readonly consultationFairnessService: ConsultationFairnessService,
    private readonly eligibilityResolver: ConsultationEligibilityResolverService,
  ) {}

  canHandle(payload: FlowDecryptedPayload): boolean {
    const a = payload.data?.action;
    return (
      a === 'fetch_consultation_affiliates' ||
      (!a && payload.screen === 'SCREEN_CONSULTATION_IDENTIFICATION')
    );
  }

  async handle(data: Record<string, unknown>): Promise<FlowResponse> {
    const { doc_type, doc_number } = data as unknown as FetchConsultationAffiliatesData;
    const cleanDoc = typeof doc_number === 'string' ? doc_number.trim() : '';
    const cleanType = typeof doc_type === 'string' ? doc_type.trim().toUpperCase() : '';

    const person = await this.personRepo.findOne({
      where: { typeIdentityCard: cleanType as TypeIdentityCard, identityCard: cleanDoc },
      relations: { contractPersons: { contract: true, person: { plan: true }, plan: true } },
    });

    const allCps = await this.collectAffiliates(person);
    if (allCps.length === 0) {
      return buildIdentificationErrorResponse(
        'Cédula no encontrada',
        'No se encontró un afiliado registrado con ese documento. Verifica los datos e intenta nuevamente.',
      );
    }

    const activeCps = allCps.filter((cp) => cp.contract?.status === ContractStatus.ACTIVE);
    if (activeCps.length === 0) {
      const isSuspended = allCps.some((cp) => cp.contract?.status === ContractStatus.SUSPENDED);
      return buildIdentificationErrorResponse(
        isSuspended ? 'Contrato suspendido' : 'Contrato inactivo',
        isSuspended
          ? 'Tu contrato se encuentra SUSPENDIDO por mora. Regulariza tu pago desde "Pagar mi Plan" para poder agendar.'
          : 'Tu contrato se encuentra INACTIVO. Comunícate con atención al cliente para más información.',
      );
    }

    const nonGraceCps = activeCps.filter(
      (cp) => !isContractInReactivationGrace(cp.contract).inGrace,
    );
    if (nonGraceCps.length === 0) {
      const grace = isContractInReactivationGrace(activeCps[0].contract);
      return buildIdentificationErrorResponse(
        'Período de carencia activo',
        `Tu contrato fue reactivado recientemente (carencia de 7 días). Podrás agendar a partir del ${grace.eligibleDateLabel ?? 'próximo día hábil'}.`,
      );
    }

    const periods = await this.periodRepo.find({
      where: {
        contractPersonId: In(nonGraceCps.map((c) => c.id)),
        status: CoveragePeriodStatus.ACTIVE,
      },
    });
    const eligibleCps = filterEligibleConsultationAffiliates(nonGraceCps, periods);
    if (eligibleCps.length === 0) {
      return buildIdentificationErrorResponse(
        'Cobertura no disponible',
        'No hay afiliados activos con saldo de cobertura disponible para agendar.',
      );
    }

    if (eligibleCps.length === 1) {
      const next = await this.eligibilityResolver.buildAffiliateNextScreen(eligibleCps[0]);
      if (next.status === 'BLOCKED') {
        return buildIdentificationErrorResponse(next.title, next.message);
      }
      return next.response;
    }

    const affiliates = await Promise.all(
      eligibleCps.map(async (cp) => {
        const [fairness, activeAppt] = await Promise.all([
          this.consultationFairnessService.getFairnessStatus(cp.id),
          this.eligibilityResolver.findActiveFutureAppointment(cp.id),
        ]);
        return mapAffiliateFlowOption(cp, fairness, Boolean(activeAppt));
      }),
    );

    return {
      screen: 'SCREEN_CONSULTATION_BENEFICIARY',
      data: {
        affiliates,
        has_error: false,
        error_text: '',
        doc_type: cleanType,
        doc_number: cleanDoc,
      },
    };
  }

  private async collectAffiliates(person: Person | null): Promise<ContractPerson[]> {
    const ownCps = person?.contractPersons ?? [];
    if (ownCps.length === 0) return [];
    const titularIds = ownCps
      .filter((cp) => (cp.role === PersonRole.TITULAR || cp.isBillingOwner) && cp.contract?.id)
      .map((cp) => cp.contract.id);
    const familyCps = titularIds.length
      ? await this.cpRepo.find({
          where: { contract: { id: In(titularIds) } },
          relations: { contract: true, person: { plan: true }, plan: true },
        })
      : [];
    return Array.from(new Map([...ownCps, ...familyCps].map((cp) => [cp.id, cp])).values());
  }
}
