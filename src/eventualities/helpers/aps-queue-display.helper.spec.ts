import { describe, expect, it } from 'vitest';
import { EventualityStatus } from '../enums/eventuality.enum';
import {
  buildQueueDisplaySnapshot,
  classifyQueueStage,
  formatDoctorDisplayName,
  formatNextQueueNumber,
  formatQueueShortName,
  parseQueueNumericSuffix,
  type QueueDisplaySourceRow,
} from './aps-queue-display.helper';

describe('aps-queue-display.helper', () => {
  describe('formatNextQueueNumber & parseQueueNumericSuffix', () => {
    it('formats sequential daily numbers A-001 through A-1000+', () => {
      expect(formatNextQueueNumber(0)).toBe('A-001');
      expect(formatNextQueueNumber(-3)).toBe('A-001');
      expect(formatNextQueueNumber(4)).toBe('A-005');
      expect(formatNextQueueNumber(99)).toBe('A-100');
      expect(formatNextQueueNumber(999)).toBe('A-1000');
    });

    it('parses numeric suffix from existing queue numbers', () => {
      expect(parseQueueNumericSuffix('A-001')).toBe(1);
      expect(parseQueueNumericSuffix('A-042')).toBe(42);
      expect(parseQueueNumericSuffix('A-1005')).toBe(1005);
      expect(parseQueueNumericSuffix(null)).toBe(0);
      expect(parseQueueNumericSuffix('INVALID')).toBe(0);
    });
  });

  describe('formatQueueShortName', () => {
    it('formats first name and initial of first last name in title case', () => {
      expect(formatQueueShortName('MARÍA ALEJANDRA GONZÁLEZ PÉREZ')).toBe('María G.');
      expect(formatQueueShortName('carlos mendoza')).toBe('Carlos M.');
      expect(formatQueueShortName('JUAN CARLOS RODRÍGUEZ')).toBe('Juan R.');
      expect(formatQueueShortName('Sofía')).toBe('Sofía');
      expect(formatQueueShortName('   ')).toBe('Paciente');
      expect(formatQueueShortName(null)).toBe('Paciente');
    });
  });

  describe('formatDoctorDisplayName', () => {
    it('formats doctor short display name or returns null', () => {
      expect(formatDoctorDisplayName({ firstName: 'Ana María', lastName: 'Rojas Pérez' })).toBe(
        'Dr(a). Ana Rojas',
      );
      expect(formatDoctorDisplayName(null)).toBeNull();
    });
  });

  describe('classifyQueueStage', () => {
    it('classifies DOCTOR_QUEUE without calledAt as WAITING', () => {
      expect(
        classifyQueueStage({
          status: EventualityStatus.DOCTOR_QUEUE,
          calledAt: null,
          doctorId: null,
        }),
      ).toBe('WAITING');
    });

    it('classifies DOCTOR_QUEUE with calledAt or CLINIC_PROCESS with doctorId as CALLED_IN_CONSULTATION', () => {
      expect(
        classifyQueueStage({
          status: EventualityStatus.DOCTOR_QUEUE,
          calledAt: new Date('2026-11-29T10:15:00Z'),
          doctorId: 'doc-1',
        }),
      ).toBe('CALLED_IN_CONSULTATION');

      expect(
        classifyQueueStage({
          status: EventualityStatus.CLINIC_PROCESS,
          calledAt: null,
          doctorId: 'doc-1',
        }),
      ).toBe('CALLED_IN_CONSULTATION');
    });

    it('returns null for attended or non-queue statuses', () => {
      expect(
        classifyQueueStage({
          status: EventualityStatus.WAITING_INVOICE,
          calledAt: new Date(),
          doctorId: 'doc-1',
        }),
      ).toBeNull();
    });
  });

  describe('buildQueueDisplaySnapshot', () => {
    it('separates currentCalled, nextUp, waitingQueue, counts attended, and enforces Zero-PHI', () => {
      const now = new Date('2026-11-29T14:00:00Z');
      const rows: QueueDisplaySourceRow[] = [
        {
          id: 'ev-called-1',
          queueNumber: 'A-001',
          status: EventualityStatus.DOCTOR_QUEUE,
          calledAt: new Date('2026-11-29T13:50:00Z'),
          admissionDate: new Date('2026-11-29T12:00:00Z'),
          createdAt: new Date('2026-11-29T12:00:00Z'),
          doctorId: 'doc-1',
          clinicName: 'Consultorio 1',
          personName: 'MARÍA ALEJANDRA GONZÁLEZ PÉREZ',
          doctor: { firstName: 'Luis', lastName: 'Marcano' },
        },
        {
          id: 'ev-called-2',
          queueNumber: 'A-002',
          status: EventualityStatus.DOCTOR_QUEUE,
          calledAt: new Date('2026-11-29T13:55:00Z'),
          admissionDate: new Date('2026-11-29T12:05:00Z'),
          createdAt: new Date('2026-11-29T12:05:00Z'),
          doctorId: 'doc-2',
          clinicName: 'Consultorio 2',
          personName: 'PEDRO PÉREZ',
          doctor: { firstName: 'Elena', lastName: 'Díaz' },
        },
        ...Array.from({ length: 16 }, (_, idx) => ({
          id: `ev-wait-${idx + 1}`,
          queueNumber: `A-${String(idx + 3).padStart(3, '0')}`,
          status: EventualityStatus.DOCTOR_QUEUE,
          calledAt: null,
          admissionDate: new Date(`2026-11-29T12:${String(10 + idx).padStart(2, '0')}:00Z`),
          createdAt: new Date(`2026-11-29T12:${String(10 + idx).padStart(2, '0')}:00Z`),
          doctorId: null,
          clinicName: 'Centro Médico SIRCA',
          personName: `PACIENTE${idx + 1} APELLIDO${idx + 1}`,
          doctor: null,
        })),
        {
          id: 'ev-attended-1',
          queueNumber: 'A-000',
          status: EventualityStatus.CLOSED,
          calledAt: new Date('2026-11-29T11:30:00Z'),
          admissionDate: new Date('2026-11-29T11:00:00Z'),
          createdAt: new Date('2026-11-29T11:00:00Z'),
          doctorId: 'doc-1',
          clinicName: 'Consultorio 1',
          personName: 'ANA LÓPEZ',
          doctor: { firstName: 'Luis', lastName: 'Marcano' },
        },
      ];

      const snapshot = buildQueueDisplaySnapshot(rows, now);

      expect(snapshot.serverTime).toBe(now.toISOString());
      expect(snapshot.currentCalled).toHaveLength(2);
      expect(snapshot.currentCalled[0].queueNumber).toBe('A-002');
      expect(snapshot.currentCalled[0].patientShortName).toBe('Pedro P.');
      expect(snapshot.currentCalled[0].doctorDisplayName).toBe('Dr(a). Elena Díaz');
      expect(snapshot.currentCalled[1].patientShortName).toBe('María G.');

      expect(snapshot.nextUp).toHaveLength(3);
      expect(snapshot.nextUp.map((i) => i.queueNumber)).toEqual(['A-003', 'A-004', 'A-005']);

      expect(snapshot.waitingQueue).toHaveLength(12);
      expect(snapshot.waitingQueue[0].queueNumber).toBe('A-006');
      expect(snapshot.totalWaiting).toBe(16);

      expect(snapshot.stats).toEqual({
        waitingCount: 16,
        inConsultationCount: 2,
        attendedTodayCount: 1,
      });

      const serialized = JSON.stringify(snapshot);
      const forbiddenKeys = [
        'personId',
        'identityCard',
        'contractCode',
        'notes',
        'reasonForConsultation',
        'cie10',
        'medicalReport',
        'phone',
        'email',
      ];
      for (const key of forbiddenKeys) {
        expect(serialized).not.toContain(`"${key}"`);
      }
      expect(serialized).not.toContain('GONZÁLEZ');
    });

    it('orders waitingQueue by queueSortAt before admissionDate when a patient was postponed', () => {
      const rows: QueueDisplaySourceRow[] = [
        {
          id: 'ev-1',
          queueNumber: 'A-001',
          status: EventualityStatus.DOCTOR_QUEUE,
          calledAt: null,
          queueSortAt: new Date('2026-11-29T13:00:00Z'),
          admissionDate: new Date('2026-11-29T12:00:00Z'),
          createdAt: new Date('2026-11-29T12:00:00Z'),
          doctorId: null,
          personName: 'PRIMERO POSPUESTO',
        },
        {
          id: 'ev-2',
          queueNumber: 'A-002',
          status: EventualityStatus.DOCTOR_QUEUE,
          calledAt: null,
          queueSortAt: null,
          admissionDate: new Date('2026-11-29T12:05:00Z'),
          createdAt: new Date('2026-11-29T12:05:00Z'),
          doctorId: null,
          personName: 'SEGUNDO EN ESPERA',
        },
      ];

      const snapshot = buildQueueDisplaySnapshot(rows, new Date('2026-11-29T13:05:00Z'));
      expect(snapshot.nextUp.map((i) => i.queueNumber)).toEqual(['A-002', 'A-001']);
    });
  });
});
