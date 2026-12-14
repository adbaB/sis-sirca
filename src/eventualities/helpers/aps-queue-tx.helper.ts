import { DateTime } from 'luxon';
import { EntityManager } from 'typeorm';
import {
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { User } from '../../users/entities/user.entity';
import { Eventuality } from '../entities/eventuality.entity';
import { EventualityStatus, EventualityType } from '../enums/eventuality.enum';

export async function resolveAuthorizedApsDoctorInTx(
  em: EntityManager,
  userId: string,
): Promise<string> {
  const user = await em.getRepository(User).findOne({
    where: { id: userId },
    relations: { doctor: true },
  });
  if (!user || !user.doctorId || !user.doctor) {
    throw new InvalidDomainOperationException(
      'Tu usuario no tiene un perfil médico vinculado para atender pacientes.',
    );
  }
  if (user.doctor.isMedicalAuditor) {
    throw new UnauthorizedDomainException(
      'El perfil de Médico Auditor es de solo lectura y no permite reclamar pacientes en cola.',
    );
  }
  if (user.doctor.canAttendAps === false) {
    throw new UnauthorizedDomainException(
      'Tu perfil médico no está habilitado para atender pacientes en la cola APS.',
    );
  }
  return user.doctorId;
}

export async function lockAndLoadTodayWaitingRowsInTx(
  em: EntityManager,
  refDate: Date,
): Promise<Eventuality[]> {
  const dtCaracas = DateTime.fromJSDate(refDate).setZone(CARACAS_ZONE);
  const dateStr = dtCaracas.isValid
    ? dtCaracas.toFormat('yyyy-MM-dd')
    : DateTime.now().setZone(CARACAS_ZONE).toFormat('yyyy-MM-dd');
  const dayDt = DateTime.fromISO(dateStr, { zone: CARACAS_ZONE });

  await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`aps_queue:${dateStr}`]);
  return em
    .getRepository(Eventuality)
    .createQueryBuilder('e')
    .select([
      'e.id',
      'e.queueNumber',
      'e.doctorId',
      'e.calledAt',
      'e.queueSortAt',
      'e.admissionDate',
      'e.createdAt',
    ])
    .where('e.type = :type', { type: EventualityType.APS })
    .andWhere('e.status = :status', { status: EventualityStatus.DOCTOR_QUEUE })
    .andWhere('e.calledAt IS NULL')
    .andWhere('COALESCE(e.admissionDate, e.createdAt) BETWEEN :startOfDay AND :endOfDay', {
      startOfDay: dayDt.startOf('day').toJSDate(),
      endOfDay: dayDt.endOf('day').toJSDate(),
    })
    .getMany();
}
