import { EntityManager } from 'typeorm';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { NursingOrdersCommandService } from '../../nursing/services/nursing-orders-command.service';
import { SaveInterconsultationDto } from '../dto/save-interconsultation.dto';
import { Eventuality, EventualityStatus } from '../entities/eventuality.entity';
import { EventualityInterconsultation } from '../entities/eventuality-interconsultation.entity';
import { EventualityMedicalReport } from '../entities/eventuality-medical-report.entity';
import { EventualityTreatmentItem } from '../entities/eventuality-treatment-item.entity';
import { tryAssignApsDefaultServiceOnClose } from './aps-default-service.helper';
import { mapTreatmentItemPayloads } from './eventuality-clinical-attention.helper';
import { hasOpenInterconsultations } from './interconsultation.helper';
import { validateAndNormalizeTreatmentItemsInTx } from './prescription-variant-guard.helper';

export async function replaceInterconsultationTreatmentsInTx(
  em: EntityManager,
  eventuality: Eventuality,
  ic: EventualityInterconsultation,
  dto: SaveInterconsultationDto,
  userId: string,
  nursingOrdersCommandService?: NursingOrdersCommandService,
): Promise<void> {
  const itemRepo = em.getRepository(EventualityTreatmentItem);
  const normalized = await validateAndNormalizeTreatmentItemsInTx(em, dto.treatmentItems ?? []);
  await itemRepo.delete({ eventualityId: eventuality.id, interconsultationId: ic.id });

  const payloads = mapTreatmentItemPayloads(eventuality.id, normalized, {
    doctorId: ic.assignedDoctorId,
    interconsultationId: ic.id,
  });
  if (payloads.length > 0) {
    await itemRepo.save(payloads.map((p) => itemRepo.create(p)));
  }

  const allEventualityItems = await itemRepo.find({
    where: { eventualityId: eventuality.id },
    order: { sortOrder: 'ASC', createdAt: 'ASC' },
  });
  await nursingOrdersCommandService?.syncOrderFromConsultation(
    em,
    eventuality,
    allEventualityItems,
    dto.generalTreatmentNotes ?? ic.generalTreatmentNotes,
    ic.assignedDoctorId,
    userId,
  );
}

export async function finalizeInterconsultationDischargeInTx(
  em: EntityManager,
  eventuality: Eventuality,
  ic: EventualityInterconsultation,
  doctor: Doctor | null,
): Promise<boolean> {
  const allIcs = await em.getRepository(EventualityInterconsultation).find({
    where: { eventualityId: eventuality.id },
    select: ['id', 'status'],
  });
  const stillOpen = hasOpenInterconsultations(allIcs);

  if (ic.dischargeDiagnosis || ic.admissionDiagnosis) {
    const mrRepo = em.getRepository(EventualityMedicalReport);
    const mr = await mrRepo.findOne({ where: { eventualityId: eventuality.id } });
    if (mr) {
      mr.dischargeDiagnosis =
        ic.dischargeDiagnosis ?? ic.admissionDiagnosis ?? mr.dischargeDiagnosis;
      await mrRepo.save(mr);
    }
  }

  if (!stillOpen) {
    eventuality.status = EventualityStatus.WAITING_INVOICE;
    eventuality.dischargeDate = new Date();
    await tryAssignApsDefaultServiceOnClose(em, eventuality, doctor);
    await em.getRepository(Eventuality).save(eventuality);
    return true;
  }
  return false;
}
