import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  ContractCoveragePeriod,
  CoveragePeriodStatus,
} from '../../../contracts/entities/contract-coverage-period.entity';
import { ContractPerson, PersonRole } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import { Person, TypeIdentityCard } from '../../../persons/entities/person.entity';
import {
  buildSpecialtyFlowOptions,
  filterEligibleConsultationAffiliates,
  mapAffiliateFlowOption,
} from '../../helpers/consultation-flow.helper';
import type {
  FetchConsultationAffiliatesData,
  FlowDecryptedPayload,
  FlowResponse,
} from '../../interfaces/flow.interface';
import { FlowActionHandler } from '../flow-handler.interface';

@Injectable()
export class FetchConsultationAffiliatesHandler implements FlowActionHandler {
  constructor(
    @InjectRepository(Person) private readonly personRepo: Repository<Person>,
    @InjectRepository(ContractPerson) private readonly cpRepo: Repository<ContractPerson>,
    @InjectRepository(ContractCoveragePeriod)
    private readonly periodRepo: Repository<ContractCoveragePeriod>,
    @InjectRepository(Doctor) private readonly doctorRepo: Repository<Doctor>,
    @Inject(forwardRef(() => ConsultationFairnessService))
    private readonly consultationFairnessService: ConsultationFairnessService,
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
      relations: { contractPersons: { contract: true, person: true, plan: true } },
    });

    const allCps = await this.collectAffiliates(person);
    if (allCps.length === 0)
      return this.err('No se encontró un afiliado registrado con ese documento.');
    const activeCps = allCps.filter((cp) => cp.contract?.status === ContractStatus.ACTIVE);
    if (activeCps.length === 0) {
      return this.err(
        allCps.some((cp) => cp.contract?.status === ContractStatus.SUSPENDED)
          ? 'Tu contrato se encuentra SUSPENDIDO por mora. Regulariza tu pago para agendar.'
          : 'Tu contrato se encuentra INACTIVO. Comunícate con atención al cliente.',
      );
    }

    const periods = await this.periodRepo.find({
      where: {
        contractPersonId: In(activeCps.map((c) => c.id)),
        status: CoveragePeriodStatus.ACTIVE,
      },
    });
    const eligibleCps = filterEligibleConsultationAffiliates(activeCps, periods);
    if (eligibleCps.length === 0)
      return this.err('No hay afiliados activos con cobertura disponible para agendar.');

    const [affiliates, doctors] = await Promise.all([
      Promise.all(
        eligibleCps.map(async (cp) =>
          mapAffiliateFlowOption(
            cp,
            await this.consultationFairnessService.getFairnessStatus(cp.id),
          ),
        ),
      ),
      this.doctorRepo.find({
        where: { isActive: true, isMedicalAuditor: false, canScheduleConsultations: true },
        select: ['specialty'],
      }),
    ]);

    return {
      screen: 'SCREEN_CONSULTATION_BENEFICIARY',
      data: {
        affiliates,
        specialties: buildSpecialtyFlowOptions(doctors),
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
          relations: { contract: true, person: true, plan: true },
        })
      : [];
    return Array.from(new Map([...ownCps, ...familyCps].map((cp) => [cp.id, cp])).values());
  }

  private err(error_message: string): FlowResponse {
    return { screen: 'SCREEN_CONSULTATION_IDENTIFICATION', data: { error: true, error_message } };
  }
}
