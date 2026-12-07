import { formatDateES } from '../../common/utils/date.util';
import { MovementCategory } from '../../eventualities/entities/eventuality-movement.entity';
import { EventualityStatus, EventualityType } from '../../eventualities/enums/eventuality.enum';
import { StatementPeriodInput } from '../interfaces/eventuality-statement.interface';

export const EVENTUALITY_TYPE_ORDER: readonly EventualityType[] = [
  EventualityType.APS,
  EventualityType.CONSULTATION,
  EventualityType.STUDY,
  EventualityType.EMERGENCY,
  EventualityType.HOSPITALIZATION,
];

export const EVENTUALITY_TYPE_LABELS: Record<EventualityType, string> = {
  [EventualityType.APS]: 'APS',
  [EventualityType.CONSULTATION]: 'Consulta',
  [EventualityType.STUDY]: 'Estudio',
  [EventualityType.EMERGENCY]: 'Emergencia',
  [EventualityType.HOSPITALIZATION]: 'Hospitalización',
};

export const EVENTUALITY_STATUS_LABELS: Record<EventualityStatus, string> = {
  [EventualityStatus.PENDING_APPROVAL]: 'Pendiente Aprobación',
  [EventualityStatus.CLINIC_PROCESS]: 'En Proceso Clínico',
  [EventualityStatus.DOCTOR_QUEUE]: 'En Cola Médica',
  [EventualityStatus.SCHEDULED]: 'Agendada',
  [EventualityStatus.WAITING_INVOICE]: 'Esperando Factura',
  [EventualityStatus.UNDER_ADMIN_REVIEW]: 'Revisión Admin.',
  [EventualityStatus.CLOSED]: 'Cerrada',
  [EventualityStatus.CANCELLED]: 'Cancelada',
  [EventualityStatus.REJECTED]: 'Rechazada',
};

export const MOVEMENT_CATEGORY_LABELS: Record<MovementCategory, string> = {
  [MovementCategory.MEDICAMENTO]: 'Medicamento',
  [MovementCategory.MATERIAL]: 'Material',
  [MovementCategory.SERVICIO]: 'Servicio',
  [MovementCategory.HONORARIOS]: 'Honorarios',
  [MovementCategory.FACTURA_GLOBAL]: 'Factura Global',
  [MovementCategory.OTRO]: 'Otro',
};

export const roundMoney = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export const isInactiveEventualityStatus = (status: EventualityStatus): boolean =>
  status === EventualityStatus.CANCELLED || status === EventualityStatus.REJECTED;

export const formatStatementPeriodLabel = (p: StatementPeriodInput): string =>
  `#${p.periodNumber} · ${formatDateES(p.startDate, 'dd/MM/yyyy')} - ${formatDateES(p.expirationDate, 'dd/MM/yyyy')}`;
