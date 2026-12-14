import {
  QueueDisplayItemDto,
  QueueDisplaySnapshotDto,
  QueueDisplayStage,
} from '../dto/queue-display-response.dto';
import { EventualityStatus } from '../enums/eventuality.enum';
import { resolveQueueSortTimestamp } from './aps-queue-fifo.helper';

export interface QueueDisplayDoctorRef {
  readonly firstName: string;
  readonly lastName: string;
}

export interface QueueDisplaySourceRow {
  readonly id: string;
  readonly queueNumber?: string | null;
  readonly status: EventualityStatus;
  readonly calledAt?: Date | string | null;
  readonly queueSortAt?: Date | string | null;
  readonly admissionDate?: Date | string | null;
  readonly createdAt: Date | string;
  readonly doctorId?: string | null;
  readonly clinicName?: string | null;
  readonly personName?: string | null;
  readonly doctor?: QueueDisplayDoctorRef | null;
}

const MAX_CURRENT_CALLED = 6;
const MAX_NEXT_UP = 3;
const MAX_WAITING_VISIBLE = 12;

const ATTENDED_STATUSES: ReadonlySet<EventualityStatus> = new Set([
  EventualityStatus.WAITING_INVOICE,
  EventualityStatus.UNDER_ADMIN_REVIEW,
  EventualityStatus.CLOSED,
]);

function toTitleWord(word: string): string {
  const clean = word.trim();
  if (!clean) return '';
  return clean.charAt(0).toLocaleUpperCase('es-VE') + clean.slice(1).toLocaleLowerCase('es-VE');
}

function toIsoOrNull(value?: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toTimestampMs(value?: Date | string | null): number {
  if (!value) return 0;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

export function parseQueueNumericSuffix(queueNumber?: string | null): number {
  if (!queueNumber) return 0;
  const match = /^A-(\d+)$/i.exec(queueNumber.trim());
  if (!match) return 0;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export function formatNextQueueNumber(currentMax: number): string {
  const safeMax = Number.isFinite(currentMax) && currentMax > 0 ? Math.floor(currentMax) : 0;
  const next = safeMax + 1;
  return `A-${String(next).padStart(3, '0')}`;
}

export function formatQueueShortName(fullName?: string | null): string {
  const trimmed = (fullName ?? '').trim();
  if (!trimmed) return 'Paciente';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Paciente';

  const firstName = toTitleWord(parts[0]);
  if (parts.length === 1) return firstName;

  const lastNameCandidate = parts.length >= 3 ? parts[2] : parts[1];
  const initial = lastNameCandidate.charAt(0).toLocaleUpperCase('es-VE');
  return initial ? `${firstName} ${initial}.` : firstName;
}

export function formatDoctorDisplayName(doctor?: QueueDisplayDoctorRef | null): string | null {
  if (!doctor) return null;
  const first = (doctor.firstName ?? '').trim().split(/\s+/)[0] ?? '';
  const last = (doctor.lastName ?? '').trim().split(/\s+/)[0] ?? '';
  const combined = [toTitleWord(first), toTitleWord(last)].filter(Boolean).join(' ');
  return combined ? `Dr(a). ${combined}` : null;
}

export function classifyQueueStage(
  row: Pick<QueueDisplaySourceRow, 'status' | 'calledAt' | 'doctorId'>,
): QueueDisplayStage | null {
  if (row.status === EventualityStatus.DOCTOR_QUEUE && row.calledAt != null) {
    return 'CALLED_IN_CONSULTATION';
  }
  if (row.status === EventualityStatus.CLINIC_PROCESS && row.doctorId != null) {
    return 'CALLED_IN_CONSULTATION';
  }
  if (row.status === EventualityStatus.DOCTOR_QUEUE && row.calledAt == null) {
    return 'WAITING';
  }
  return null;
}

function toQueueDisplayItem(
  row: QueueDisplaySourceRow,
  stage: QueueDisplayStage,
): QueueDisplayItemDto {
  return {
    id: row.id,
    queueNumber: row.queueNumber?.trim() || 'S/N',
    patientShortName: formatQueueShortName(row.personName),
    stage,
    doctorDisplayName: formatDoctorDisplayName(row.doctor),
    roomName: row.clinicName?.trim() || null,
    calledAt: toIsoOrNull(row.calledAt),
    admissionDate: toIsoOrNull(row.admissionDate ?? row.createdAt),
  };
}

export interface QueueDisplayEntityInput {
  readonly id: string;
  readonly queueNumber?: string | null;
  readonly status: EventualityStatus;
  readonly calledAt?: Date | string | null;
  readonly queueSortAt?: Date | string | null;
  readonly admissionDate?: Date | string | null;
  readonly createdAt: Date | string;
  readonly doctorId?: string | null;
  readonly clinicName?: string | null;
  readonly person?: { readonly name?: string | null } | null;
  readonly doctor?: QueueDisplayDoctorRef | null;
}

export function mapEntityToQueueSourceRow(e: QueueDisplayEntityInput): QueueDisplaySourceRow {
  return {
    id: e.id,
    queueNumber: e.queueNumber ?? null,
    status: e.status,
    calledAt: e.calledAt ?? null,
    queueSortAt: e.queueSortAt ?? null,
    admissionDate: e.admissionDate ?? null,
    createdAt: e.createdAt,
    doctorId: e.doctorId ?? null,
    clinicName: e.clinicName ?? null,
    personName: e.person?.name ?? null,
    doctor: e.doctor ? { firstName: e.doctor.firstName, lastName: e.doctor.lastName } : null,
  };
}

export function buildQueueDisplaySnapshot(
  rows: readonly QueueDisplaySourceRow[],
  now: Date = new Date(),
): QueueDisplaySnapshotDto {
  const calledRows: QueueDisplaySourceRow[] = [];
  const waitingRows: QueueDisplaySourceRow[] = [];
  let attendedTodayCount = 0;

  for (const row of rows) {
    const stage = classifyQueueStage(row);
    if (stage === 'CALLED_IN_CONSULTATION') {
      calledRows.push(row);
    } else if (stage === 'WAITING') {
      waitingRows.push(row);
    } else if (ATTENDED_STATUSES.has(row.status)) {
      attendedTodayCount += 1;
    }
  }

  calledRows.sort((a, b) => {
    const calledDiff = toTimestampMs(b.calledAt) - toTimestampMs(a.calledAt);
    if (calledDiff !== 0) return calledDiff;
    return (
      toTimestampMs(b.admissionDate ?? b.createdAt) - toTimestampMs(a.admissionDate ?? a.createdAt)
    );
  });

  waitingRows.sort((a, b) => {
    const sortDiff = resolveQueueSortTimestamp(a) - resolveQueueSortTimestamp(b);
    if (sortDiff !== 0) return sortDiff;
    return toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt);
  });

  const currentCalled = calledRows
    .slice(0, MAX_CURRENT_CALLED)
    .map((r) => toQueueDisplayItem(r, 'CALLED_IN_CONSULTATION'));
  const waitingItems = waitingRows.map((r) => toQueueDisplayItem(r, 'WAITING'));

  return {
    serverTime: now.toISOString(),
    currentCalled,
    nextUp: waitingItems.slice(0, MAX_NEXT_UP),
    waitingQueue: waitingItems.slice(MAX_NEXT_UP, MAX_NEXT_UP + MAX_WAITING_VISIBLE),
    totalWaiting: waitingItems.length,
    stats: {
      waitingCount: waitingItems.length,
      inConsultationCount: calledRows.length,
      attendedTodayCount,
    },
  };
}
