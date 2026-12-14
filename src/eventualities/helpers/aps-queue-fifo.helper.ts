import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';

export interface FifoQueueCandidate {
  readonly id: string;
  readonly queueNumber?: string | null;
  readonly doctorId?: string | null;
  readonly calledAt?: Date | string | null;
  readonly queueSortAt?: Date | string | null;
  readonly admissionDate?: Date | string | null;
  readonly createdAt: Date | string;
}

function toMs(value?: Date | string | null): number {
  if (!value) return 0;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

export function resolveQueueSortTimestamp(row: FifoQueueCandidate): number {
  return toMs(row.queueSortAt ?? row.admissionDate ?? row.createdAt);
}

export function sortWaitingQueueFifo<T extends FifoQueueCandidate>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const sortDiff = resolveQueueSortTimestamp(a) - resolveQueueSortTimestamp(b);
    if (sortDiff !== 0) return sortDiff;
    const createdDiff = toMs(a.createdAt) - toMs(b.createdAt);
    if (createdDiff !== 0) return createdDiff;
    return a.id.localeCompare(b.id);
  });
}

export function isEligibleWaitingRowForDoctor(row: FifoQueueCandidate, doctorId: string): boolean {
  return row.calledAt == null && (!row.doctorId || row.doctorId === doctorId);
}

export function findNextEligibleWaitingPatient<T extends FifoQueueCandidate>(
  rows: readonly T[],
  doctorId: string,
): T | null {
  const eligible = rows.filter((row) => isEligibleWaitingRowForDoctor(row, doctorId));
  if (eligible.length === 0) return null;
  return sortWaitingQueueFifo(eligible)[0] ?? null;
}

export function assertFifoClaimAllowed(params: {
  readonly target: FifoQueueCandidate;
  readonly waitingRows: readonly FifoQueueCandidate[];
  readonly doctorId: string;
}): void {
  const { target, waitingRows, doctorId } = params;

  if (target.calledAt != null) {
    if (target.doctorId === doctorId) {
      return;
    }
    throw new InvalidDomainOperationException(
      'Este paciente ya fue llamado y está siendo atendido por otro médico.',
    );
  }

  if (target.doctorId && target.doctorId !== doctorId) {
    throw new InvalidDomainOperationException(
      'Este paciente está pre-asignado a otro médico en la cola de espera.',
    );
  }

  const next = findNextEligibleWaitingPatient(waitingRows, doctorId);
  if (next && next.id !== target.id) {
    const turnLabel = next.queueNumber?.trim() || 'el primero en espera';
    throw new InvalidDomainOperationException(
      `Debe respetar el orden de llegada. El siguiente turno por atender es ${turnLabel}.`,
    );
  }
}

export function assertFifoPostponeAllowed(params: {
  readonly target: FifoQueueCandidate;
  readonly waitingRows: readonly FifoQueueCandidate[];
  readonly doctorId: string;
}): void {
  const { target, waitingRows, doctorId } = params;

  if (target.calledAt != null) {
    throw new InvalidDomainOperationException(
      'No puede posponer un paciente que ya fue llamado a consulta.',
    );
  }

  if (target.doctorId && target.doctorId !== doctorId) {
    throw new InvalidDomainOperationException(
      'No puede posponer un paciente pre-asignado a otro médico.',
    );
  }

  const next = findNextEligibleWaitingPatient(waitingRows, doctorId);
  if (next && next.id !== target.id) {
    const turnLabel = next.queueNumber?.trim() || 'el primero en espera';
    throw new InvalidDomainOperationException(
      `Solo se puede posponer el siguiente turno en espera (${turnLabel}).`,
    );
  }
}
