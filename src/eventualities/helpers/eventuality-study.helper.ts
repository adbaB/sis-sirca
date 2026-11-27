import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { CreateFromRequestsDto } from '../dto/create-from-requests.dto';
import { CreateGeneralEventualityDto } from '../dto/create-general-eventuality.dto';
import { CreateHospitalizationDto } from '../dto/create-hospitalization.dto';
import { EventualityType } from '../entities/eventuality.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
  ServiceRequestType,
} from '../entities/eventuality-service-request.entity';

export interface StudyPreloadSpec {
  readonly medicalServiceId?: string | null;
  readonly itemName: string;
  readonly cost: number;
  readonly salePrice: number;
}

const STUDY_REQUEST_TYPES: ReadonlySet<ServiceRequestType> = new Set([
  ServiceRequestType.LABORATORY,
  ServiceRequestType.IMAGING,
  ServiceRequestType.SPECIAL_STUDY,
]);

export function validatePendingRequestsGroup(
  requests: readonly EventualityServiceRequest[],
  targetType: EventualityType,
): void {
  const first = requests[0];
  for (const req of requests) {
    if (req.status !== ServiceRequestStatus.PENDING) {
      throw new InvalidDomainOperationException(
        `La solicitud "${req.serviceName}" ya fue procesada o cancelada.`,
      );
    }
    if (req.personId !== first.personId || req.contractPersonId !== first.contractPersonId) {
      throw new InvalidDomainOperationException(
        'Todas las solicitudes a agrupar deben pertenecer al mismo paciente.',
      );
    }
    if (targetType === EventualityType.STUDY && !STUDY_REQUEST_TYPES.has(req.requestType)) {
      throw new InvalidDomainOperationException(
        `La solicitud "${req.serviceName}" de tipo ${req.requestType} no puede agruparse en una eventualidad de tipo STUDY.`,
      );
    }
  }
}

export function buildStudyPreloadSpecs(
  requests: readonly EventualityServiceRequest[],
  srvById: ReadonlyMap<string, MedicalService>,
  fallbackSrv: MedicalService | null,
  appliedFactor: number,
): StudyPreloadSpec[] {
  return requests.map((req) => {
    const srv =
      (req.medicalServiceId ? srvById.get(req.medicalServiceId) : undefined) ??
      req.medicalService ??
      fallbackSrv;
    const cost = srv && Number(srv.cost) > 0 ? Number(srv.cost) : 0;
    const salePrice =
      srv && Number(srv.salePrice) > 0
        ? Number(srv.salePrice)
        : Number((cost * appliedFactor).toFixed(2));
    return {
      medicalServiceId: srv?.id ?? req.medicalServiceId ?? null,
      itemName: req.serviceName,
      cost,
      salePrice,
    };
  });
}

export function buildGeneralHospitalizationDto(
  dto: CreateGeneralEventualityDto,
): CreateHospitalizationDto {
  return {
    personId: dto.personId,
    contractPersonId: dto.contractPersonId,
    clinicName: dto.clinicName || 'Centro Médico Prestador',
    admissionReason: dto.notes || 'Hospitalización médica',
    admissionDate: dto.admissionDate,
    doctorId: dto.doctorId,
    medicalServiceId: dto.medicalServiceId,
    parentEventualityId: dto.parentEventualityId,
    notes: dto.notes,
  };
}

export function buildRequestsHospitalizationDto(
  first: EventualityServiceRequest,
  dto: CreateFromRequestsDto,
): CreateHospitalizationDto {
  return {
    personId: first.personId,
    contractPersonId: first.contractPersonId,
    clinicName: dto.clinicName || 'Centro Médico Prestador',
    admissionReason: dto.notes || `Hospitalización derivada de orden médica (${first.serviceName})`,
    admissionDate: dto.admissionDate,
    doctorId: dto.doctorId,
    medicalServiceId: dto.medicalServiceId,
    parentEventualityId: first.eventualityId,
    serviceRequestIds: dto.requestIds,
    notes: dto.notes,
  };
}
