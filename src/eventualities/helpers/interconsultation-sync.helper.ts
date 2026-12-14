import { EntityManager, In } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { ServiceRequestItemDto } from '../dto/save-aps-consultation-items.dto';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import {
  EventualityInterconsultation,
  InterconsultationStatus,
} from '../entities/eventuality-interconsultation.entity';
import {
  EventualityServiceRequest,
  ServiceRequestType,
} from '../entities/eventuality-service-request.entity';

/**
 * Valida órdenes de servicio emitidas desde APS (exige servicio activo del catálogo clínico
 * y, cuando es Interconsulta asignada a un médico, valida razón obligatoria y médico destino).
 */
export async function validateAndNormalizeApsServiceRequestsInTx(
  em: EntityManager,
  eventualityType: EventualityType,
  items: readonly ServiceRequestItemDto[],
): Promise<ServiceRequestItemDto[]> {
  if (items.length === 0) return [];

  if (eventualityType === EventualityType.APS) {
    for (const sr of items) {
      if (!sr.medicalServiceId) {
        throw new InvalidDomainOperationException(
          'Toda orden o estudio debe seleccionarse desde el catálogo de servicios de la clínica.',
        );
      }
    }
  }

  const serviceIds = Array.from(
    new Set(items.map((sr) => sr.medicalServiceId).filter((id): id is string => Boolean(id))),
  );
  const serviceMap = new Map<string, MedicalService>();
  if (serviceIds.length > 0) {
    const services = await em.getRepository(MedicalService).find({
      where: { id: In(serviceIds) },
    });
    for (const s of services) serviceMap.set(s.id, s);
  }

  const assignedDoctorIds = Array.from(
    new Set(
      items
        .filter((sr) => sr.requestType === ServiceRequestType.CONSULTATION && sr.assignedDoctorId)
        .map((sr) => sr.assignedDoctorId as string),
    ),
  );
  const doctorMap = new Map<string, Doctor>();
  if (assignedDoctorIds.length > 0) {
    const doctors = await em.getRepository(Doctor).find({
      where: { id: In(assignedDoctorIds) },
    });
    for (const d of doctors) doctorMap.set(d.id, d);
  }

  return items.map((sr) => {
    let resolvedName = sr.serviceName;
    if (sr.medicalServiceId) {
      const srv = serviceMap.get(sr.medicalServiceId);
      if (!srv || srv.isActive === false) {
        throw new InvalidDomainOperationException(
          'El servicio médico seleccionado en la orden no existe o se encuentra inactivo.',
        );
      }
      resolvedName = srv.name;
    }

    if (sr.requestType === ServiceRequestType.CONSULTATION && sr.assignedDoctorId) {
      const reason = sr.clinicalJustification?.trim() || '';
      if (reason.length < 3) {
        throw new InvalidDomainOperationException(
          'Debe escribir la razón clínica de la interconsulta (mínimo 3 caracteres).',
        );
      }
      const assignedDoc = doctorMap.get(sr.assignedDoctorId);
      if (!assignedDoc || !assignedDoc.isActive || assignedDoc.isMedicalAuditor) {
        throw new InvalidDomainOperationException(
          'El médico seleccionado para la interconsulta no está activo o no puede atender consultas.',
        );
      }
    }

    return {
      ...sr,
      serviceName: resolvedName,
    };
  });
}

/**
 * Crea o actualiza interconsultas internas vinculadas a órdenes `CONSULTATION` con `assignedDoctorId`,
 * y cancela las interconsultas aún `PENDING` cuya orden fue retirada antes de iniciarse.
 */
export async function syncInterconsultationsFromRequestsInTx(
  em: EntityManager,
  eventuality: Eventuality,
  requestingDoctorId: string | null,
  savedPendingRequests: readonly EventualityServiceRequest[],
): Promise<void> {
  const icRepo = em.getRepository(EventualityInterconsultation);
  const existingIcs = await icRepo.find({ where: { eventualityId: eventuality.id } });

  const consultationWithDoctor = savedPendingRequests.filter(
    (sr) => sr.requestType === ServiceRequestType.CONSULTATION && sr.assignedDoctorId,
  );
  const activeSrIds = new Set(consultationWithDoctor.map((sr) => sr.id));

  for (const existing of existingIcs) {
    if (
      existing.status === InterconsultationStatus.PENDING &&
      existing.serviceRequestId &&
      !activeSrIds.has(existing.serviceRequestId)
    ) {
      existing.status = InterconsultationStatus.CANCELLED;
      await icRepo.save(existing);
    }
  }

  for (const sr of consultationWithDoctor) {
    const match = existingIcs.find(
      (ic) =>
        ic.serviceRequestId === sr.id ||
        (ic.assignedDoctorId === sr.assignedDoctorId &&
          ic.status !== InterconsultationStatus.CANCELLED &&
          ic.status !== InterconsultationStatus.COMPLETED),
    );
    if (match) {
      match.serviceRequestId = sr.id;
      match.assignedDoctorId = sr.assignedDoctorId as string;
      match.reason = sr.clinicalJustification?.trim() || match.reason;
      if (match.status === InterconsultationStatus.CANCELLED) {
        match.status = InterconsultationStatus.PENDING;
      }
      await icRepo.save(match);
    } else {
      await icRepo.save(
        icRepo.create({
          eventualityId: eventuality.id,
          serviceRequestId: sr.id,
          requestingDoctorId,
          assignedDoctorId: sr.assignedDoctorId as string,
          reason: sr.clinicalJustification?.trim() || 'Interconsulta médica',
          status: InterconsultationStatus.PENDING,
          isDischargeReport: false,
          secondaryCie10Codes: [],
        }),
      );
    }
  }
}

export async function hasOpenInterconsultationsInTx(
  em: EntityManager,
  eventualityId: string,
): Promise<boolean> {
  const icRepo = em.getRepository(EventualityInterconsultation);
  const rows = await icRepo.find({
    where: { eventualityId },
    select: ['id', 'status'],
  });
  return rows.some(
    (r) =>
      r.status === InterconsultationStatus.PENDING ||
      r.status === InterconsultationStatus.IN_PROGRESS,
  );
}
