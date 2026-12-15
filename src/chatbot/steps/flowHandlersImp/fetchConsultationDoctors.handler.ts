import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ContractPerson, PersonRole } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import {
  buildCoveredSpecialtyOptions,
  buildIdentificationErrorResponse,
  isContractInReactivationGrace,
} from '../../helpers/consultation-flow.helper';
import type {
  FetchConsultationDoctorsData,
  FlowDecryptedPayload,
  FlowResponse,
} from '../../interfaces/flow.interface';
import { ConsultationEligibilityResolverService } from '../../services/consultation-eligibility-resolver.service';
import { FlowActionHandler } from '../flow-handler.interface';

@Injectable()
export class FetchConsultationDoctorsHandler implements FlowActionHandler {
  constructor(
    @InjectRepository(ContractPerson) private readonly cpRepo: Repository<ContractPerson>,
    @Inject(forwardRef(() => ConsultationFairnessService))
    private readonly consultationFairnessService: ConsultationFairnessService,
    private readonly eligibilityResolver: ConsultationEligibilityResolverService,
  ) {}

  canHandle(payload: FlowDecryptedPayload): boolean {
    const dataAction = payload.data?.action;
    return (
      dataAction === 'fetch_consultation_doctors' ||
      (!dataAction && payload.screen === 'SCREEN_CONSULTATION_SPECIALTY')
    );
  }

  async handle(data: Record<string, unknown>): Promise<FlowResponse> {
    const { contract_person_id, specialty } = data as unknown as FetchConsultationDoctorsData;
    const cleanSpec = typeof specialty === 'string' ? specialty.trim() : '';
    if (!contract_person_id || !cleanSpec) {
      return buildIdentificationErrorResponse(
        'Datos incompletos',
        'Debe seleccionar un afiliado y una especialidad médica válida.',
      );
    }

    const cp = await this.cpRepo.findOne({
      where: { id: contract_person_id },
      relations: { contract: true, plan: true, person: { plan: true } },
    });
    if (!cp || cp.contract?.status !== ContractStatus.ACTIVE) {
      return buildIdentificationErrorResponse(
        'Contrato no activo',
        'El afiliado seleccionado no pertenece a un contrato activo.',
      );
    }

    const grace = isContractInReactivationGrace(cp.contract);
    if (grace.inGrace) {
      return buildIdentificationErrorResponse(
        'Período de carencia activo',
        `Tu contrato está en carencia de 7 días hasta el ${grace.eligibleDateLabel}.`,
      );
    }

    const fairness = await this.consultationFairnessService.getFairnessStatus(cp.id);
    if (!fairness.canBookNow) {
      const hint = fairness.nextOpeningDate
        ? ` Próxima fecha disponible: ${fairness.nextOpeningDate}.`
        : '';
      return buildIdentificationErrorResponse(
        'Límite de consultas alcanzado',
        `${fairness.blockedReason ?? 'No puedes agendar en este momento.'}${hint}`,
      );
    }

    const eligible = await this.eligibilityResolver.resolveCoveredDoctorsForAffiliate(
      cp,
      cleanSpec,
    );
    if (eligible.length === 0) {
      const allCovered = await this.eligibilityResolver.resolveCoveredDoctorsForAffiliate(cp);
      const specialties = buildCoveredSpecialtyOptions(allCovered);
      if (specialties.length === 0) {
        return buildIdentificationErrorResponse(
          'Sin médicos disponibles',
          'No hay médicos disponibles cubiertos por tu plan en este momento.',
        );
      }
      const roleLabel = cp.role === PersonRole.TITULAR ? 'Titular' : 'Afiliado';
      const planName = cp.plan?.name ?? cp.person?.plan?.name ?? 'Plan SIRCA';
      return {
        screen: 'SCREEN_CONSULTATION_SPECIALTY',
        data: {
          specialties,
          affiliate_summary: `${cp.person?.name || 'Afiliado'} (${roleLabel}) • ${planName}`,
          fairness_summary: `Horizonte disponible: hasta ${fairness.maxBookingDate} (${fairness.horizonDays} días).`,
          has_error: true,
          error_text: `No hay médicos disponibles para ${cleanSpec} en tu plan. Elige otra especialidad.`,
          contract_person_id: cp.id,
          person_id: cp.person.id,
        },
      };
    }

    return {
      screen: 'SCREEN_CONSULTATION_DOCTOR',
      data: {
        doctors: eligible.map((d) => ({
          id: d.id,
          title: `Dr(a). ${d.firstName} ${d.lastName}`.slice(0, 30),
          description: d.specialty,
        })),
        specialty_label: `Especialidad: ${cleanSpec}`,
        fairness_summary: `Horizonte permitido: hasta ${fairness.maxBookingDate} (${fairness.horizonDays} días).`,
        has_error: false,
        error_text: '',
        contract_person_id: cp.id,
        person_id: cp.person.id,
      },
    };
  }
}
